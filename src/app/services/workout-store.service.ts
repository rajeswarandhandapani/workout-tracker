import { Injectable } from '@angular/core';
import { createDb, requestPersist } from '../kit/idb';
import type { WorkoutDay, WorkoutSettings } from '../domain/models';
import type { WorkoutSyncLedger } from '../domain/sync-merge';

export type WorkoutStoreMutation =
  | { kind: 'days'; upserted: string[]; deleted: string[] }
  | { kind: 'settings' }
  | { kind: 'replaceAll'; prevDates: string[]; nextDates: string[] };

@Injectable({ providedIn: 'root' })
export class WorkoutStoreService {
  private readonly db = createDb({
    name: 'workout-tracker',
    version: 1,
    stores: [{ name: 'days', keyPath: 'date' }, { name: 'kv' }],
  });

  private onMutation: ((mutation: WorkoutStoreMutation) => void) | null = null;

  setMutationListener(listener: (mutation: WorkoutStoreMutation) => void): void {
    this.onMutation = listener;
  }

  allDays(): Promise<WorkoutDay[]> {
    return this.db.getAll<WorkoutDay>('days');
  }

  async putDay(day: WorkoutDay): Promise<void> {
    requestPersist();
    await this.db.put('days', day);
    this.onMutation?.({ kind: 'days', upserted: [day.date], deleted: [] });
  }

  async deleteDay(date: string): Promise<void> {
    await this.db.del('days', date);
    this.onMutation?.({ kind: 'days', upserted: [], deleted: [date] });
  }

  getKv<T>(key: string): Promise<T | undefined> {
    return this.db.getKv<T>(key);
  }

  async setKv<T>(key: string, value: T): Promise<void> {
    await this.db.setKv(key, value);
    if (key === 'settings') {
      this.onMutation?.({ kind: 'settings' });
    }
  }

  eraseAll(): Promise<void> {
    return this.db.eraseAll();
  }

  async replaceAll(days: WorkoutDay[], settings: WorkoutSettings): Promise<void> {
    const prevDates = (await this.allDays()).map(d => d.date);
    await this.db.run(['days', 'kv'], 'readwrite', tx => {
      const dayStore = tx.objectStore('days');
      dayStore.clear();
      for (const d of days) dayStore.put(d);
      const kv = tx.objectStore('kv');
      const ledgerReq = kv.get('syncLedger') as IDBRequest<WorkoutSyncLedger | undefined>;
      ledgerReq.onsuccess = () => {
        kv.clear();
        if (ledgerReq.result) kv.put(ledgerReq.result, 'syncLedger');
        kv.put(settings, 'settings');
      };
    });
    this.onMutation?.({
      kind: 'replaceAll',
      prevDates,
      nextDates: days.map(d => d.date),
    });
  }

  async applySyncMerge(
    days: WorkoutDay[],
    settings: WorkoutSettings,
    ledger: WorkoutSyncLedger,
  ): Promise<void> {
    requestPersist();
    await this.db.run(['days', 'kv'], 'readwrite', tx => {
      const dayStore = tx.objectStore('days');
      dayStore.clear();
      for (const d of days) dayStore.put(d);

      const kv = tx.objectStore('kv');
      const backupReq = kv.get('lastBackup') as IDBRequest<string | undefined>;
      const remReq = kv.get('lastReminder') as IDBRequest<string | undefined>;
      backupReq.onsuccess = () => {
        remReq.onsuccess = () => {
          kv.clear();
          if (backupReq.result !== undefined) kv.put(backupReq.result, 'lastBackup');
          if (remReq.result !== undefined) kv.put(remReq.result, 'lastReminder');
          kv.put(settings, 'settings');
          kv.put(ledger, 'syncLedger');
        };
      };
    });
  }
}
