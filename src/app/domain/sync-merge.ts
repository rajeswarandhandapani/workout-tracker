// Pure domain chunking and multi-device merge logic for Workout Tracker cloud sync.

import { mergeRecordMap, type ExportedChunk, type PulledChunk } from '../kit/cloud-sync';
import { DEFAULT_REMINDER, cleanSettings } from './logic';
import type { WorkoutDay, WorkoutSettings } from './models';

export const SETTINGS_CHUNK_ID = 'settings';

const YYYY_MM_RE = /^\d{4}-\d{2}/;

export interface WorkoutUiPrefs {
  theme?: string;
}

export interface WorkoutSyncLedger {
  days: Record<string, number>;
  deletedDays: Record<string, number>;
  settingsUpdatedAt: number;
}

export interface WorkoutSnapshot {
  days: WorkoutDay[];
  settings: WorkoutSettings;
  ledger: WorkoutSyncLedger;
  uiPrefs?: WorkoutUiPrefs;
}

interface SyncRecord<T> {
  item?: T;
  _updatedAt: number;
  _deleted?: boolean;
}

interface DaysChunkPayload {
  v: 1;
  kind: 'days';
  records: Record<string, SyncRecord<WorkoutDay>>;
}

interface SettingsChunkPayload {
  v: 1;
  kind: 'settings';
  value: WorkoutSettings;
  uiPrefs?: WorkoutUiPrefs;
  _updatedAt: number;
}

export function dayChunkId(date: string): string {
  const m = date?.match(YYYY_MM_RE);
  return m ? `days-${m[0]}` : 'days-other';
}

export function emptyWorkoutSyncLedger(): WorkoutSyncLedger {
  return {
    days: {},
    deletedDays: {},
    settingsUpdatedAt: 0,
  };
}

export function cleanWorkoutSyncLedger(raw: unknown): WorkoutSyncLedger {
  const base = emptyWorkoutSyncLedger();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<WorkoutSyncLedger>;

  if (r.days && typeof r.days === 'object') {
    for (const [k, v] of Object.entries(r.days)) {
      if (typeof v === 'number' && Number.isFinite(v)) base.days[k] = v;
    }
  }
  if (r.deletedDays && typeof r.deletedDays === 'object') {
    for (const [k, v] of Object.entries(r.deletedDays)) {
      if (typeof v === 'number' && Number.isFinite(v)) base.deletedDays[k] = v;
    }
  }
  if (typeof r.settingsUpdatedAt === 'number' && Number.isFinite(r.settingsUpdatedAt)) {
    base.settingsUpdatedAt = r.settingsUpdatedAt;
  }
  return base;
}

export function normalizeWorkoutSettings(raw: unknown): WorkoutSettings {
  const cleaned = cleanSettings(raw);
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  return {
    startDate: cleaned.startDate ?? null,
    rest: cleaned.rest ?? 90,
    ...(cleaned.exerciseRest !== undefined ? { exerciseRest: cleaned.exerciseRest } : {}),
    beep: cleaned.beep ?? true,
    step: cleaned.step ?? 5,
    routine: rec && rec['routine'] === null ? null : cleaned.routine ?? null,
    ...(cleaned.splitRoutines ? { splitRoutines: cleaned.splitRoutines } : {}),
    custom: cleaned.custom ?? [],
    reminder: cleaned.reminder ?? { ...DEFAULT_REMINDER, days: [...DEFAULT_REMINDER.days] },
  };
}

export function buildWorkoutChunks(
  snapshot: WorkoutSnapshot,
  onlyChunkIds?: string[],
): ExportedChunk[] {
  const filterSet = onlyChunkIds ? new Set(onlyChunkIds) : null;
  const { ledger } = snapshot;

  const dayChunks = new Map<string, Record<string, SyncRecord<WorkoutDay>>>();
  const ensureDayChunk = (cid: string): Record<string, SyncRecord<WorkoutDay>> => {
    let map = dayChunks.get(cid);
    if (!map) {
      map = {};
      dayChunks.set(cid, map);
    }
    return map;
  };

  for (const day of snapshot.days) {
    const cid = dayChunkId(day.date);
    ensureDayChunk(cid)[day.date] = {
      item: day,
      _updatedAt: ledger.days[day.date] ?? 1,
    };
  }
  for (const [date, deletedAt] of Object.entries(ledger.deletedDays)) {
    const map = ensureDayChunk(dayChunkId(date));
    if (!map[date]) {
      map[date] = { _deleted: true, _updatedAt: deletedAt };
    }
  }

  const settingsPayload: SettingsChunkPayload = {
    v: 1,
    kind: 'settings',
    value: snapshot.settings,
    ...(snapshot.uiPrefs ? { uiPrefs: snapshot.uiPrefs } : {}),
    _updatedAt: ledger.settingsUpdatedAt || 1,
  };

  const out: ExportedChunk[] = [];
  if (filterSet) {
    for (const cid of filterSet) {
      if (cid.startsWith('days-')) {
        out.push({
          chunkId: cid,
          data: {
            v: 1,
            kind: 'days',
            records: dayChunks.get(cid) ?? {},
          } satisfies DaysChunkPayload,
        });
      } else if (cid === SETTINGS_CHUNK_ID) {
        out.push({ chunkId: SETTINGS_CHUNK_ID, data: settingsPayload });
      }
    }
    return out;
  }

  for (const [cid, records] of dayChunks.entries()) {
    out.push({
      chunkId: cid,
      data: { v: 1, kind: 'days', records } satisfies DaysChunkPayload,
    });
  }
  out.push({ chunkId: SETTINGS_CHUNK_ID, data: settingsPayload });
  return out;
}

export function mergeWorkoutChunks(
  local: WorkoutSnapshot,
  remoteChunks: PulledChunk[],
): {
  days: WorkoutDay[];
  settings: WorkoutSettings;
  uiPrefs?: WorkoutUiPrefs;
  ledger: WorkoutSyncLedger;
  changed: boolean;
  localWinsChunks: string[];
} {
  const ledger = cleanWorkoutSyncLedger(local.ledger);
  const dayMap = new Map<string, WorkoutDay>(local.days.map(d => [d.date, d]));
  let settings = local.settings;
  let uiPrefs: WorkoutUiPrefs | undefined;
  let changed = false;
  const localWinsChunks = new Set<string>();

  for (const chunk of remoteChunks) {
    if (chunk.deleted || !chunk.data || typeof chunk.data !== 'object') continue;
    const payload = chunk.data as Partial<DaysChunkPayload | SettingsChunkPayload>;

    if (payload.kind === 'days' && payload.records && typeof payload.records === 'object') {
      const localRecs: Record<string, SyncRecord<WorkoutDay>> = {};
      for (const d of dayMap.values()) {
        if (dayChunkId(d.date) === chunk.chunkId) {
          localRecs[d.date] = {
            item: d,
            _updatedAt: ledger.days[d.date] ?? 1,
          };
        }
      }
      for (const [date, deletedAt] of Object.entries(ledger.deletedDays)) {
        if (dayChunkId(date) === chunk.chunkId && !localRecs[date]) {
          localRecs[date] = { _deleted: true, _updatedAt: deletedAt };
        }
      }

      const res = mergeRecordMap(
        localRecs,
        payload.records as Record<string, SyncRecord<WorkoutDay>>,
      );
      if (res.changed) changed = true;
      if (res.localWins.length > 0) localWinsChunks.add(chunk.chunkId);

      for (const [date, rec] of Object.entries(res.merged)) {
        if (rec._deleted) {
          dayMap.delete(date);
          delete ledger.days[date];
          ledger.deletedDays[date] = rec._updatedAt || Date.now();
        } else if (rec.item) {
          dayMap.set(date, rec.item);
          ledger.days[date] = rec._updatedAt || 1;
          delete ledger.deletedDays[date];
        }
      }
    } else if (payload.kind === 'settings') {
      const remotePayload = payload as Partial<SettingsChunkPayload>;
      const remoteTs = typeof remotePayload._updatedAt === 'number' ? remotePayload._updatedAt : 0;
      const localTs = ledger.settingsUpdatedAt || 0;
      if (remoteTs > localTs && remotePayload.value) {
        settings = normalizeWorkoutSettings(remotePayload.value);
        if (remotePayload.uiPrefs && typeof remotePayload.uiPrefs === 'object') {
          const p = remotePayload.uiPrefs as Record<string, unknown>;
          if (typeof p['theme'] === 'string') {
            uiPrefs = { theme: p['theme'] };
          }
        }
        ledger.settingsUpdatedAt = remoteTs;
        changed = true;
      } else if (localTs > remoteTs) {
        localWinsChunks.add(SETTINGS_CHUNK_ID);
      }
    }
  }

  return {
    days: Array.from(dayMap.values()),
    settings,
    ...(uiPrefs ? { uiPrefs } : {}),
    ledger,
    changed,
    localWinsChunks: Array.from(localWinsChunks),
  };
}
