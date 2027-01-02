// Countdown rest/hold timer with Wake Lock, 880 Hz double beep, and ±15s / Skip controls.

import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { type SavedTimer, type SavedTimerAudit, parseSavedTimer } from '../domain/logic';
import type { RestAuditEntry, RestAuditStatus } from '../domain/models';

const STORAGE_KEY = 'workout-tracker-timer';

const stamp = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export type RestRecordedListener = (date: string, entry: RestAuditEntry) => void;

@Injectable({ providedIn: 'root' })
export class RestTimerService {
  private readonly destroyRef = inject(DestroyRef);

  readonly running = signal(false);
  readonly label = signal('Rest');
  readonly remainingSec = signal(0);
  readonly progressPct = signal(100);
  readonly formattedTime = computed(() => stamp(this.remainingSec()));

  private end = 0;
  private total = 0;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private audio: AudioContext | null = null;
  private beepOn = true;
  private wake: WakeLockSentinel | null = null;
  private audit: SavedTimerAudit | null = null;
  private onRestRecorded: RestRecordedListener | null = null;

  constructor() {
    if (typeof document !== 'undefined') {
      const onVis = () => {
        if (document.visibilityState === 'visible' && this.ticker) {
          this.update();
          if (this.ticker) this.keepAwake(true);
        }
      };
      document.addEventListener('visibilitychange', onVis);
      this.destroyRef.onDestroy(() => {
        document.removeEventListener('visibilitychange', onVis);
        this.stop('silent');
      });
      this.resume();
    }
  }

  setRestRecordedListener(listener: RestRecordedListener | null): void {
    this.onRestRecorded = listener;
  }

  start(
    seconds: number,
    {
      beep = true,
      label = 'Rest',
      audit,
    }: {
      beep?: boolean;
      label?: string;
      audit?: Omit<SavedTimerAudit, 'id' | 'startedAt' | 'targetSec'>;
    } = {},
  ): void {
    // If a tracked rest timer is already running, log how long was actually rested before replacing it.
    if (this.running() && this.audit) {
      this.emitAudit('skipped', Date.now());
    }
    this.beepOn = beep;
    this.label.set(label);
    this.prepareAudio();
    const now = Date.now();
    this.total = seconds * 1000;
    this.end = now + this.total;
    this.audit = audit
      ? {
          id: `rest-${now}-${Math.random().toString(36).slice(2, 7)}`,
          date: audit.date,
          kind: audit.kind,
          from: audit.from,
          ...(audit.setNumber != null ? { setNumber: audit.setNumber } : {}),
          startedAt: now,
          targetSec: Math.round(seconds),
        }
      : null;
    this.save();
    this.run();
  }

  private run(): void {
    this.running.set(true);
    this.update();
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = setInterval(() => this.update(), 250);
    this.keepAwake(true);
  }

  /** Picks up a timer that was running when the page reloaded or the phone closed the app. */
  private resume(): void {
    let saved: SavedTimer | null = null;
    try {
      saved = parseSavedTimer(localStorage.getItem(STORAGE_KEY), Date.now());
      if (!saved) localStorage.removeItem(STORAGE_KEY);
    } catch {}
    if (!saved) return;
    this.end = saved.end;
    this.total = saved.total;
    this.beepOn = saved.beep;
    this.label.set(saved.label);
    this.audit = saved.audit ?? null;
    this.run();
    // Browsers only allow sound after a tap, so get the beep ready on the next one.
    document.addEventListener('pointerdown', () => this.prepareAudio(), { once: true });
  }

  private save(): void {
    const timer: SavedTimer = {
      end: this.end,
      total: this.total,
      label: this.label(),
      beep: this.beepOn,
      ...(this.audit ? { audit: this.audit } : {}),
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(timer));
    } catch {}
  }

  private prepareAudio(): void {
    if (!this.beepOn || typeof AudioContext === 'undefined') return;
    try {
      this.audio ??= new AudioContext();
      this.audio.resume();
    } catch {
      this.audio = null;
    }
  }

  adjust(deltaSeconds: number): void {
    if (!this.running()) return;
    this.end = Math.max(Date.now() + 1000, this.end + deltaSeconds * 1000);
    this.total = Math.max(this.total, this.end - Date.now());
    this.save();
    this.update();
  }

  stop(reason: RestAuditStatus | 'silent' = 'skipped'): void {
    const wasRunning = this.running();
    const activeAudit = this.audit;
    const endedAt = reason === 'completed' ? this.end : Date.now();
    this.audit = null;
    if (this.ticker) {
      clearInterval(this.ticker);
      this.ticker = null;
    }
    this.running.set(false);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
    this.keepAwake(false);
    if (wasRunning && activeAudit && reason !== 'silent') {
      this.onRestRecorded?.(activeAudit.date, {
        id: activeAudit.id,
        kind: activeAudit.kind,
        from: activeAudit.from,
        ...(activeAudit.setNumber != null ? { setNumber: activeAudit.setNumber } : {}),
        startedAt: activeAudit.startedAt,
        endedAt: Math.max(activeAudit.startedAt, endedAt),
        actualSec: Math.max(0, Math.round((Math.max(activeAudit.startedAt, endedAt) - activeAudit.startedAt) / 1000)),
        targetSec: activeAudit.targetSec,
        status: reason,
      });
    }
  }

  private emitAudit(status: RestAuditStatus, endedAt: number): void {
    const activeAudit = this.audit;
    this.audit = null;
    if (!activeAudit) return;
    const clampedEnd = Math.max(activeAudit.startedAt, endedAt);
    this.onRestRecorded?.(activeAudit.date, {
      id: activeAudit.id,
      kind: activeAudit.kind,
      from: activeAudit.from,
      ...(activeAudit.setNumber != null ? { setNumber: activeAudit.setNumber } : {}),
      startedAt: activeAudit.startedAt,
      endedAt: clampedEnd,
      actualSec: Math.max(0, Math.round((clampedEnd - activeAudit.startedAt) / 1000)),
      targetSec: activeAudit.targetSec,
      status,
    });
  }

  private update(): void {
    const rem = this.end - Date.now();
    const left = Math.ceil(rem / 1000);
    if (left <= 0) {
      if (rem > -3000) {
        // Use actual finish moment when the tab was active; if returning much later, cap at scheduled end.
        this.emitAudit('completed', Date.now());
        this.stop('silent');
        this.beep();
        try {
          navigator?.vibrate?.([200, 100, 200]);
        } catch {}
      } else {
        this.stop('completed');
      }
      return;
    }
    this.remainingSec.set(left);
    this.progressPct.set(this.total > 0 ? Math.max(0, Math.min(100, (rem / this.total) * 100)) : 0);
  }

  private beep(): void {
    if (!this.beepOn || !this.audio) return;
    for (const at of [0, 0.28]) {
      const osc = this.audio.createOscillator();
      const gain = this.audio.createGain();
      osc.frequency.value = 880;
      gain.gain.value = 0.15;
      osc.connect(gain).connect(this.audio.destination);
      osc.start(this.audio.currentTime + at);
      osc.stop(this.audio.currentTime + at + 0.18);
    }
  }

  private async keepAwake(on: boolean): Promise<void> {
    try {
      if (on && !this.wake && navigator?.wakeLock) {
        this.wake = await navigator.wakeLock.request('screen');
        this.wake.addEventListener?.('release', () => {
          this.wake = null;
        });
      }
      if (!on && this.wake) {
        await this.wake.release();
        this.wake = null;
      }
    } catch {
      this.wake = null;
    }
  }
}
