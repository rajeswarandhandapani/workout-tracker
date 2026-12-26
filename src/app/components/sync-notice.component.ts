// One line at the top of every page, shown only while changes are not reaching the account.

import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CloudSyncService } from '../kit/cloud-sync.service';

@Component({
  selector: 'wt-sync-notice',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (sync.status() === 'offline' || sync.status() === 'error') {
      <div class="sync-notice" role="status" data-testid="sync-notice">
        <span>{{ sync.status() === 'offline' ? 'Offline. Changes are saved on this device.' : 'Changes are not syncing.' }}</span>
        <button type="button" class="text-btn" (click)="retry()">Retry</button>
      </div>
    }
  `,
})
export class SyncNoticeComponent {
  readonly sync = inject(CloudSyncService);

  retry(): void {
    void this.sync.syncNow();
  }
}
