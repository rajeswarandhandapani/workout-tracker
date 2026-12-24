// Bottom tab bar: the app's main navigation.

import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { WorkoutStateService } from '../services/workout-state.service';

interface Tab {
  label: string;
  path: string;
  /** Outline icon, drawn in a 24 × 24 box. */
  icon: string;
}

const TABS: readonly Tab[] = [
  { label: 'Today', path: '/', icon: 'M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 10h16M8 3v4M16 3v4M9 15.5l2 2 4-4' },
  { label: 'Progress', path: '/progress', icon: 'M5 20v-7M12 20V5M19 20v-11' },
  { label: 'Plan', path: '/plan', icon: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01' },
  { label: 'Settings', path: '/data', icon: 'M4 7h9M19 7h1M4 17h1M11 17h9M13.4 7a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0-5.2 0M5.4 17a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0-5.2 0' },
];

@Component({
  selector: 'wt-tab-bar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive],
  template: `
    <nav class="tab-bar" aria-label="Main">
      <div class="tab-bar-inner">
        @for (tab of tabs; track tab.path) {
          <button
            type="button"
            class="tab-btn"
            [routerLink]="tab.path"
            routerLinkActive
            #rla="routerLinkActive"
            [routerLinkActiveOptions]="{ exact: tab.path === '/' }"
            [attr.aria-current]="rla.isActive ? 'page' : null"
            (click)="onTab(tab)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="tab.icon" /></svg>
            <span>{{ tab.label }}</span>
          </button>
        }
      </div>
    </nav>
  `,
})
export class TabBarComponent {
  private readonly state = inject(WorkoutStateService);
  readonly tabs = TABS;

  /** The Today tab always means today, even while an earlier day is open. */
  onTab(tab: Tab): void {
    if (tab.path === '/') this.state.openDate(this.state.today());
  }
}
