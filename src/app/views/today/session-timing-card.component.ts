import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { ConfirmDialogService } from '../../kit/confirm-dialog.service';
import { ToastService } from '../../kit/toast.service';
import {
  buildSessionSummary,
  formatClockTime,
  formatDurationSec,
  formatElapsedClock,
  formatSessionSummaryText,
  sessionElapsedMs,
} from '../../domain/logic';
import type { WorkoutDay } from '../../domain/models';
import { WorkoutStateService } from '../../services/workout-state.service';

@Component({
  selector: 'wt-session-timing-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="workout-card p-3.5 flex flex-col gap-2.5"
      aria-label="Session timing"
      data-testid="session-timing-card"
    >
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div class="flex items-center gap-2 min-w-0">
          <span
            class="session-status-dot"
            [class.is-live]="summary().isActive"
            [class.is-paused]="summary().isPaused"
            [class.is-ended]="summary().isEnded"
            aria-hidden="true"
          ></span>
          <div class="flex flex-col min-w-0">
            <h3 class="text-sm font-bold leading-tight m-0">Session timing</h3>
            <span class="text-xs opacity-75 tabular-nums" data-testid="session-status">
              {{ statusLabel() }} · <b data-testid="session-elapsed">{{ elapsedText() }}</b>
            </span>
          </div>
        </div>

        <div class="flex items-center gap-1.5 flex-wrap">
          @if (!summary().startedAt && isToday()) {
            <button
              type="button"
              class="btn btn-primary btn-sm min-h-11"
              data-testid="session-start"
              (click)="start()"
            >Start</button>
          } @else if (summary().isActive) {
            <button
              type="button"
              class="btn btn-outline btn-sm min-h-11"
              data-testid="session-pause"
              (click)="pause()"
            >Pause</button>
            <button
              type="button"
              class="btn btn-primary btn-sm min-h-11"
              data-testid="session-finish"
              (click)="finish()"
            >Finish</button>
          } @else if (summary().isPaused) {
            <button
              type="button"
              class="btn btn-primary btn-sm min-h-11"
              data-testid="session-resume"
              (click)="resume()"
            >Resume</button>
            <button
              type="button"
              class="btn btn-outline btn-sm min-h-11"
              data-testid="session-finish"
              (click)="finish()"
            >Finish</button>
          } @else if (summary().isEnded && isToday()) {
            <button
              type="button"
              class="btn btn-outline btn-sm min-h-11"
              data-testid="session-reopen"
              (click)="reopen()"
            >Reopen</button>
          }

          @if (summary().hasData) {
            <button
              type="button"
              class="btn btn-ghost btn-sm min-h-11"
              data-testid="session-timing-toggle"
              [attr.aria-expanded]="'' + expanded()"
              (click)="expanded.set(!expanded())"
            >{{ expanded() ? 'Hide' : 'Details' }}</button>
          }
        </div>
      </div>

      @if (summary().hasData) {
        <div class="flex flex-wrap gap-1.5" data-testid="session-metrics">
          @if (summary().avgSetRestSec !== null) {
            <span class="badge badge-outline badge-sm tabular-nums" data-testid="avg-set-rest">
              Avg set rest: {{ formatDur(summary().avgSetRestSec!) }}
            </span>
          }
          @if (summary().avgExerciseRestSec !== null) {
            <span class="badge badge-outline badge-sm tabular-nums" data-testid="avg-ex-rest">
              Avg transition: {{ formatDur(summary().avgExerciseRestSec!) }}
            </span>
          }
          @if (summary().skippedCount > 0) {
            <span class="badge badge-warning badge-outline badge-sm tabular-nums" data-testid="skipped-rest-count">
              Skipped: {{ summary().skippedCount }}
            </span>
          }
          @if (summary().avgSetRestSec === null && summary().avgExerciseRestSec === null && summary().skippedCount === 0) {
            <span class="text-xs opacity-70">Rest gaps appear here as you log sets.</span>
          }
        </div>

        @if (expanded()) {
          <div class="border-t border-base-300 pt-2.5 flex flex-col gap-2" data-testid="session-timeline">
            @if (summary().timeline.length > 0) {
              <ol class="m-0 p-0 list-none flex flex-col gap-1.5">
                @for (item of summary().timeline; track $index) {
                  <li class="flex items-start gap-2.5 text-xs">
                    <span class="tabular-nums opacity-70 whitespace-nowrap shrink-0 min-w-14">
                      {{ formatTime(item.at) }}
                    </span>
                    <div class="flex-1 min-w-0 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span [class.font-semibold]="item.kind !== 'rest'">{{ item.title }}</span>
                      @if (item.detail) {
                        <span
                          class="opacity-75"
                          [class.text-warning]="item.status === 'skipped'"
                          [class.text-success]="item.status === 'completed'"
                        >{{ item.detail }}</span>
                      }
                    </div>
                  </li>
                }
              </ol>
            } @else {
              <p class="text-xs opacity-70 m-0">No events logged yet.</p>
            }

            <div class="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                class="btn btn-outline btn-sm min-h-11"
                data-testid="session-copy"
                (click)="copySummary()"
              >Copy summary</button>
              <button
                type="button"
                class="btn btn-ghost btn-sm min-h-11 text-error"
                data-testid="session-reset"
                (click)="confirmReset()"
              >Reset timer</button>
            </div>
          </div>
        }
      }
    </section>
  `,
})
export class SessionTimingCardComponent {
  readonly state = inject(WorkoutStateService);
  private readonly toast = inject(ToastService);
  private readonly confirmDlg = inject(ConfirmDialogService);
  private readonly destroyRef = inject(DestroyRef);

  readonly day = input.required<WorkoutDay>();

  readonly expanded = signal(false);
  private readonly nowMs = signal(Date.now());
  private ticker: ReturnType<typeof setInterval> | null = null;

  readonly isToday = computed(() => this.day().date === this.state.today());

  readonly summary = computed(() =>
    buildSessionSummary(this.day(), id => this.state.findMove(id)?.name ?? id),
  );

  readonly elapsedMs = computed(() =>
    sessionElapsedMs(this.summary(), this.nowMs(), this.isToday()),
  );

  readonly elapsedText = computed(() => formatElapsedClock(this.elapsedMs()));

  readonly statusLabel = computed(() => {
    const s = this.summary();
    if (s.isEnded) return 'Finished';
    if (s.isPaused) return 'Paused';
    if (s.isActive) return this.isToday() ? 'Live' : 'Recorded';
    if (s.hasData) return 'Logged';
    return 'Not started';
  });

  constructor() {
    effect(() => {
      const live = this.summary().isActive && this.isToday();
      if (live && !this.ticker) {
        this.nowMs.set(Date.now());
        this.ticker = setInterval(() => this.nowMs.set(Date.now()), 1000);
      } else if (!live && this.ticker) {
        clearInterval(this.ticker);
        this.ticker = null;
      }
    });

    // Reset expanded state when switching to a different day.
    effect(() => {
      this.day().date;
      this.expanded.set(false);
    });

    this.destroyRef.onDestroy(() => {
      if (this.ticker) {
        clearInterval(this.ticker);
        this.ticker = null;
      }
    });
  }

  formatDur(sec: number): string {
    return formatDurationSec(sec);
  }

  formatTime(ms: number): string {
    return formatClockTime(ms);
  }

  start(): void {
    const now = Date.now();
    this.nowMs.set(now);
    void this.state.startSession(this.day().date, now);
  }

  pause(): void {
    const now = Date.now();
    this.nowMs.set(now);
    void this.state.pauseSession(this.day().date, now);
  }

  resume(): void {
    const now = Date.now();
    this.nowMs.set(now);
    void this.state.resumeSession(this.day().date, now);
  }

  finish(): void {
    const now = Date.now();
    this.nowMs.set(now);
    void this.state.finishSession(this.day().date, now);
    this.toast.show('Session finished.');
  }

  reopen(): void {
    const now = Date.now();
    this.nowMs.set(now);
    void this.state.reopenSession(this.day().date, now);
  }

  async copySummary(): Promise<void> {
    const text = formatSessionSummaryText(this.summary(), this.day().date, this.elapsedMs());
    try {
      await navigator.clipboard.writeText(text);
      this.toast.show('Session timing copied.');
    } catch {
      this.toast.show('Could not copy automatically.');
    }
  }

  async confirmReset(): Promise<void> {
    const ok = await this.confirmDlg.confirm(
      'Reset session timing?',
      'Your logged sets and cardio stay saved. Only the start/finish clock and rest history for this day will be cleared.',
      'Reset',
    );
    if (!ok) return;
    await this.state.resetSession(this.day().date);
    this.expanded.set(false);
    this.toast.show('Session timing reset.');
  }
}
