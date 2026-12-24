import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import type { MoveDef, WorkoutDay } from '../../domain/models';
import { RestTimerService } from '../../services/rest-timer.service';
import { SheetHistoryService } from '../../services/sheet-history.service';
import { WorkoutStateService } from '../../services/workout-state.service';
import { ExerciseCardComponent } from './exercise-card.component';

@Component({
  selector: 'wt-exercise-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ExerciseCardComponent],
  host: {
    '(document:keydown.escape)': 'requestClose()',
    '(document:keydown.tab)': 'keepFocusInside($event, false)',
    '(document:keydown.shift.tab)': 'keepFocusInside($event, true)',
  },
  template: `
    <div
      #dialog
      class="modal modal-open exercise-modal outline-none"
      tabindex="-1"
      role="dialog"
      aria-modal="true"
      [attr.aria-label]="modalTitle()"
      data-testid="exercise-modal"
    >
      <div class="modal-box exercise-modal-box border border-base-300 bg-base-100 text-base-content p-0">
        <div class="exercise-modal-header">
          <div class="min-w-0 flex items-center gap-2">
            <span class="badge badge-ghost badge-sm tabular-nums shrink-0" data-testid="modal-position">
              {{ index() + 1 }} / {{ total() }}
            </span>
            @if (familyLabel(); as fam) {
              <span class="text-xs opacity-75 truncate">{{ fam }}</span>
            }
          </div>

          <div class="flex items-center gap-1 shrink-0">
            <button
              type="button"
              class="btn btn-ghost btn-square btn-sm min-h-9 min-w-9 text-lg leading-none"
              aria-label="Previous exercise"
              [disabled]="index() <= 0"
              (click)="prev.emit()"
            >‹</button>
            <button
              type="button"
              class="btn btn-ghost btn-square btn-sm min-h-9 min-w-9 text-lg leading-none"
              aria-label="Next exercise"
              [disabled]="index() >= total() - 1"
              (click)="next.emit()"
            >›</button>
            <button
              type="button"
              class="btn btn-ghost btn-square btn-sm min-h-9 min-w-9 text-base leading-none"
              aria-label="Close exercise"
              (click)="requestClose()"
            >✕</button>
          </div>
        </div>

        <div class="exercise-modal-body" [class.has-timer]="timer.running()">
          <wt-exercise-card
            [day]="day()"
            [slot]="slot()"
            (slotSwapped)="slotSwapped.emit($event)"
            (slotRemoved)="slotRemoved.emit()"
          />
        </div>
      </div>

      <div class="modal-backdrop" (click)="requestClose()"></div>
    </div>
  `,
})
export class ExerciseModalComponent {
  readonly state = inject(WorkoutStateService);
  readonly timer = inject(RestTimerService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly sheetHistory = inject(SheetHistoryService);
  private readonly dialogRef = viewChild.required<ElementRef<HTMLElement>>('dialog');

  readonly day = input.required<WorkoutDay>();
  readonly slot = input.required<MoveDef>();
  readonly index = input.required<number>();
  readonly total = input.required<number>();

  readonly close = output<void>();
  readonly prev = output<void>();
  readonly next = output<void>();
  readonly slotSwapped = output<string>();
  readonly slotRemoved = output<void>();

  readonly activeMove = computed<MoveDef>(() => {
    const d = this.day();
    const s = this.slot();
    const swappedId = d.gym?.swaps?.[s.id];
    return (swappedId ? this.state.findMove(swappedId) : undefined) || s;
  });

  readonly familyLabel = computed(() => {
    const ex = this.activeMove();
    return ex.family || this.slot().family || (ex.custom ? 'Custom' : ex.focus);
  });

  readonly modalTitle = computed(() => `${this.activeMove().name} workout details`);

  constructor() {
    if (typeof document !== 'undefined') {
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      this.destroyRef.onDestroy(() => {
        document.body.style.overflow = prevOverflow;
      });

      const releaseHistory = this.sheetHistory.open(() => {
        this.saveTyping();
        this.close.emit();
      });
      afterNextRender(() => this.dialogRef().nativeElement.focus({ preventScroll: true }));
      this.destroyRef.onDestroy(() => {
        releaseHistory();
        // Return to the tile of the exercise that was showing.
        document
          .querySelector<HTMLElement>(`.exercise-tile[data-exercise="${CSS.escape(this.slot().id)}"]`)
          ?.focus({ preventScroll: true });
      });
    }
  }

  requestClose(): void {
    this.sheetHistory.close();
  }

  /** Leaving a field fires its change event, which saves what was typed in it. */
  private saveTyping(): void {
    const el = document.activeElement;
    if (el instanceof HTMLInputElement) el.blur();
  }

  /** Tab moves through the sheet, the timer and any toast action above it, never the page behind. */
  keepFocusInside(event: Event, backwards: boolean): void {
    const items = [this.dialogRef().nativeElement, ...document.querySelectorAll<HTMLElement>('#rest, #toast')]
      .flatMap(root => [...root.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea')])
      .filter(el => !el.matches(':disabled') && el.getClientRects().length > 0);
    if (!items.length) return;
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = at < 0 ? (backwards ? items.length - 1 : 0) : (at + (backwards ? -1 : 1) + items.length) % items.length;
    event.preventDefault();
    items[next].focus();
  }
}
