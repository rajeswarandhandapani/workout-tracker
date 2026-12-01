import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import type { MoveDef, WorkoutDay } from '../../domain/models';
import { RestTimerService } from '../../services/rest-timer.service';
import { WorkoutStateService } from '../../services/workout-state.service';
import { ExerciseCardComponent } from './exercise-card.component';

@Component({
  selector: 'wt-exercise-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ExerciseCardComponent],
  host: {
    '(document:keydown.escape)': 'onEscape()',
  },
  template: `
    <div
      class="modal modal-open exercise-modal"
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
              (click)="close.emit()"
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

      <div class="modal-backdrop" (click)="close.emit()"></div>
    </div>
  `,
})
export class ExerciseModalComponent {
  readonly state = inject(WorkoutStateService);
  readonly timer = inject(RestTimerService);
  private readonly destroyRef = inject(DestroyRef);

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
    }
  }

  onEscape(): void {
    this.close.emit();
  }
}
