import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { AppShellComponent } from './kit/app-shell.component';
import { CloudSyncService } from './kit/cloud-sync.service';
import { RestTimerComponent } from './components/rest-timer.component';
import { SyncNoticeComponent } from './components/sync-notice.component';
import { TabBarComponent } from './components/tab-bar.component';

@Component({
  selector: 'app-root',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AppShellComponent, RouterOutlet, RestTimerComponent, SyncNoticeComponent, TabBarComponent],
  // The kit's top header stays unused (hidden in styles.css): the tab bar and Settings replace it.
  template: `
    <kit-app-shell brand="Workout Tracker" [navItems]="[]" [requireAuth]="true">
      <wt-sync-notice />
      <router-outlet />
    </kit-app-shell>
    @if (sync.signedIn()) {
      <wt-rest-timer />
    }
    @if (unlocked()) {
      <wt-tab-bar />
    }
  `,
})
export class App {
  private readonly router = inject(Router);
  readonly sync = inject(CloudSyncService);
  readonly unlocked = computed(() => this.sync.signedIn() && this.sync.status() !== 'locked');

  private wasSignedIn = false;

  constructor() {
    // Signing out happens in Settings, so the next sign-in should start on Today.
    effect(() => {
      const signedIn = this.sync.signedIn();
      if (this.wasSignedIn && !signedIn) void this.router.navigateByUrl('/');
      this.wasSignedIn = signedIn;
    });
  }
}
