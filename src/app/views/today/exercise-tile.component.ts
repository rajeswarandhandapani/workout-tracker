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
  lastPerformance,
  programWeek,
  setCountFor,
  suggestNext,
} from '../../domain/logic';
import type { MoveDef, SetEntry, WorkoutDay } from '../../domain/models';
import { target } from '../../domain/plan';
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
      <div class="tile-top">
        <span class="tile-family">{{ familyLabel() }}</span>
        <span
          class="tile-status"
          [class.tile-status-done]="allDone()"
          [class.tile-status-active]="doneCount() > 0 && !allDone()"
          data-testid="tile-progress"
        >
          @if (allDone()) {
            ✓ {{ doneCount() }}/{{ totalSets() }}
          } @else {
            {{ doneCount() }}/{{ totalSets() }}
          }
        </span>
      </div>

      @if (hasArtFor(activeMove().id, activeMove().kind)) {
        <div class="tile-art" [class.tile-art-placeholder]="activeMove().custom">
          <wt-art-thumb [moveId]="activeMove().id" [kind]="activeMove().kind" />
        </div>
      }

      <div class="tile-bottom">
        <span class="tile-name">{{ activeMove().name }}</span>

        <div class="tile-meta">
          <span class="tile-plan" data-testid="tile-plan">{{ planText() }}</span>
          @if (weightBadge(); as badge) {
            <span class="tile-badge" data-testid="tile-badge">{{ badge }}</span>
          }
        </div>
        @if (needsEffort()) {
          <span class="tile-rate" data-testid="rate-effort-hint">Rate effort</span>
        }

        <div class="tile-dots" aria-hidden="true">
          @for (done of doneStates(); track $index) {
            <span class="tile-dot" [class.done]="done"></span>
          }
        </div>
      </div>
    </button>
  `,
})
export class ExerciseTileComponent {
  readonly state = inject(WorkoutStateService);

  readonly day = input.required<WorkoutDay>();
  readonly slot = input.required<MoveDef>();
  /** The first exercise with sets left, once the workout is under way. */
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

  readonly planText = computed(() =>
    target({ ...this.activeMove(), sets: this.totalSets() }),
  );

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

  readonly weightBadge = computed<string | null>(() => {
    const ex = this.activeMove();
    const savedDone = (this.day().gym?.sets?.[ex.id] || []).filter(
      (s): s is SetEntry => Boolean(s && s.done),
    );

    if (savedDone.length > 0) {
      const latest = savedDone[savedDone.length - 1];
      if (ex.weighted && latest.weight != null) return `${latest.weight} lb`;
      if (latest.value != null) return `${latest.value} ${ex.unit}`;
    }

    // A weight or rep count typed ahead of the first set.
    const typed = this.day().gym?.sets?.[ex.id]?.[0];
    if (ex.weighted && typed?.weight != null) return `${typed.weight} lb`;
    if (!ex.weighted && typed?.value != null) return `${typed.value} ${ex.unit}`;

    const sug = this.suggestion();
    if (sug) {
      if (ex.weighted && sug.weight != null) return `${sug.weight} lb`;
      if (sug.value != null) return `${sug.value} ${ex.unit}`;
    }

    const last = this.lastPerf();
    if (last && last.sets.length > 0) {
      const latest = last.sets[last.sets.length - 1];
      if (ex.weighted && latest.weight != null) return `${latest.weight} lb`;
      if (latest.value != null) return `${latest.value} ${ex.unit}`;
    }

    return null;
  });

  readonly ariaLabel = computed(() => {
    const ex = this.activeMove();
    const badge = this.weightBadge();
    const parts = [
      ex.name,
      this.familyLabel(),
      `${this.doneCount()} of ${this.totalSets()} sets done`,
      this.planText(),
    ];
    if (badge) parts.push(badge);
    return parts.join(', ');
  });

  hasArtFor(id: string, kind?: string): boolean {
    return hasArt(id, kind);
  }
}
