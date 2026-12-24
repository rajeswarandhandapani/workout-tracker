import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { ArtThumbComponent } from '../../components/exercise-art.component';
import { hasArt } from '../../domain/art';
import {
  doneSetsSummary,
  lastPerformance,
  programWeek,
  setCountFor,
  suggestNext,
} from '../../domain/logic';
import type { MoveDef, WorkoutDay } from '../../domain/models';
import { EFFORTS, target } from '../../domain/plan';
import { WorkoutStateService } from '../../services/workout-state.service';

@Component({
  selector: 'wt-exercise-tile',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ArtThumbComponent],
  template: `
    <button
      type="button"
      class="exercise-tile"
      [class.complete]="allDone()"
      [class.in-progress]="doneCount() > 0 && !allDone()"
      [class.is-next]="next()"
      [attr.data-exercise]="slot().id"
      [attr.aria-label]="ariaLabel()"
      (click)="open.emit()"
    >
      <span class="tile-art">
        @if (hasArtFor(activeMove().id, activeMove().kind)) {
          <wt-art-thumb [moveId]="activeMove().id" [kind]="activeMove().kind" />
        }
      </span>

      <span class="tile-text">
        <span class="tile-name">{{ activeMove().name }}</span>
        <span class="tile-sub">
          @if (allDone()) {
            <span data-testid="tile-progress">{{ doneText() }}</span>
            @if (needsEffort()) {
              <span class="tile-rate" data-testid="rate-effort-hint">Rate effort</span>
            }
          } @else if (doneCount() > 0) {
            <span data-testid="tile-progress">{{ doneCount() }} of {{ totalSets() }} sets done</span>
          } @else {
            <span data-testid="tile-plan">{{ planText() }}</span>
          }
        </span>
      </span>

      @if (allDone()) {
        <span class="done-mark" aria-hidden="true">✓</span>
      } @else if (goal(); as g) {
        <span class="tile-value" data-testid="tile-badge">{{ g.value }}<small> {{ g.unit }}</small></span>
      } @else {
        <span class="tile-first">First time</span>
      }
    </button>
  `,
})
export class ExerciseTileComponent {
  readonly state = inject(WorkoutStateService);

  readonly day = input.required<WorkoutDay>();
  readonly slot = input.required<MoveDef>();
  /** The exercise the main button leads to. */
  readonly next = input(false);
  readonly open = output<void>();

  readonly activeMove = computed<MoveDef>(() => {
    const d = this.day();
    const s = this.slot();
    const swappedId = d.gym?.swaps?.[s.id];
    return (swappedId ? this.state.findMove(swappedId) : undefined) || s;
  });

  readonly swapped = computed(() => this.activeMove().id !== this.slot().id);

  readonly familyLabel = computed(() => {
    const ex = this.activeMove();
    const slot = this.slot();
    if (this.swapped()) return ex.family || slot.family || 'Swapped';
    if (ex.family) return ex.family;
    return ex.custom ? 'Custom' : ex.focus;
  });

  readonly lastPerf = computed(() =>
    lastPerformance(this.state.days(), this.activeMove().id, this.day().date),
  );

  readonly totalSets = computed(() =>
    setCountFor(this.day(), this.activeMove(), this.lastPerf()),
  );

  readonly doneStates = computed<boolean[]>(() => {
    const saved = this.day().gym?.sets?.[this.activeMove().id] || [];
    const total = this.totalSets();
    return Array.from({ length: total }, (_, i) => saved[i]?.done === true);
  });

  readonly doneCount = computed(() => this.doneStates().filter(Boolean).length);
  readonly allDone = computed(() => this.totalSets() > 0 && this.doneCount() === this.totalSets());
  readonly needsEffort = computed(
    () => this.allDone() && !this.day().gym?.effort?.[this.activeMove().id],
  );

  readonly planText = computed(() => {
    const text = target({ ...this.activeMove(), sets: this.totalSets() });
    return this.activeMove().unit === 'reps' ? `${text} reps` : text;
  });

  readonly suggestion = computed(() => {
    const start = this.state.settings().startDate;
    const d = this.day().date;
    const week = start ? programWeek(d, start) : 99;
    return suggestNext(this.activeMove(), this.lastPerf(), {
      week,
      step: this.state.settings().step,
      date: d,
    });
  });

  /** The number to set up for: this session's own entry, then the suggestion, then last time. */
  readonly goal = computed<{ value: number; unit: string } | null>(() => {
    const ex = this.activeMove();
    const pick = (s: { weight?: number | null; value?: number | null } | null | undefined) => {
      const value = ex.weighted ? s?.weight : s?.value;
      return value == null ? null : { value, unit: ex.weighted ? 'lb' : ex.unit };
    };
    const sets = this.day().gym?.sets?.[ex.id] || [];
    // The last finished set, or a number typed ahead of the first one.
    return (
      pick(sets.filter(s => s?.done).at(-1)) ??
      pick(sets[0]) ??
      pick(this.suggestion()) ??
      pick(this.lastPerf()?.sets.at(-1))
    );
  });

  readonly doneText = computed(() => {
    const ex = this.activeMove();
    const effort = EFFORTS.find(e => e.id === this.day().gym?.effort?.[ex.id])?.label.toLowerCase();
    const felt = effort === 'form slipped' ? ', form slipped' : effort ? `, felt ${effort}` : '';
    return doneSetsSummary(this.day().gym?.sets?.[ex.id] || [], ex) + felt;
  });

  readonly ariaLabel = computed(() => {
    const ex = this.activeMove();
    const goal = this.goal();
    const parts = [
      ex.name,
      this.familyLabel(),
      `${this.doneCount()} of ${this.totalSets()} sets done`,
      this.planText(),
    ];
    if (goal && !this.allDone()) parts.push(`${goal.value} ${goal.unit}`);
    if (this.allDone()) parts.push(this.doneText());
    return parts.join(', ');
  });

  hasArtFor(id: string, kind?: string): boolean {
    return hasArt(id, kind);
  }
}
