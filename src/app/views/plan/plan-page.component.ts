import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MuscleMapComponent } from '../../components/exercise-art.component';
import { addDays, fromIso, isGymMode, mondayOf, scheduledModeFor, weekCardioGoal, weekdayOf } from '../../domain/logic';
import {
  ALL_FAMILIES,
  BLOCKS_2027,
  CARDIO_NOTES,
  CARDIO_RAMP_2027,
  CHECK_FIRST,
  EXERCISES,
  FOLLOW_UP,
  FOOD_NOTES,
  GYM_NOTES,
  HOLIDAY_CARDIO_GOAL,
  MISSED_DAY_NOTES,
  PLAN_2027_START,
  PROGRESSION_NOTES,
  ROUTINES,
  type RoutineKey,
  SAFETY,
  SCHEDULE_ORDER,
  SPLIT_EXERCISES,
  WORKOUT_MODES,
  alternatesOf,
  blockOfDate,
  gifUrl,
  is2027Plan,
  moveById,
  plannedSetsFor,
  scheduleForDate,
  target,
  videoUrl,
  workoutModeById,
} from '../../domain/plan';
import type { GymSplit, MoveDef } from '../../domain/models';
import { WorkoutStateService } from '../../services/workout-state.service';

const SHORT_WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short' });

@Component({
  selector: 'wt-plan-page',
  host: { class: 'page-reading' },
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MuscleMapComponent],
  template: `
    <h1 class="text-2xl font-bold tracking-tight">2027 workout plan</h1>

    <nav class="flex flex-wrap gap-1.5" aria-label="Plan sections">
      @for (j of jumps; track j.id) {
        <button type="button" class="btn btn-xs btn-outline rounded-full" (click)="jumpTo(j.id)">
          {{ j.label }}
        </button>
      }
    </nav>

    <section class="card bg-base-100 border border-base-300 shadow-xs" id="plan-schedule">
      <div class="card-body p-4 gap-2">
        <div class="flex items-baseline justify-between gap-2 flex-wrap">
          <h2 class="text-base font-bold m-0">Weekly schedule</h2>
          <span class="text-xs opacity-75" data-testid="plan-week-goal">This week: {{ weekGoal() }} min cardio</span>
        </div>
        <div class="overflow-x-auto">
          <table class="table table-xs w-full">
            <tbody>
              @for (d of scheduleRows(); track d.dayIndex) {
                <tr [class.bg-primary/10]="d.dayIndex === todayWeekday()">
                  <th scope="row" class="font-semibold">{{ d.dayName }}</th>
                  <td>{{ d.title }}</td>
                  <td class="text-right opacity-75 tabular-nums">{{ d.time }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <h3 class="text-sm font-bold mt-2 m-0">How cardio steps up</h3>
        <div class="overflow-x-auto">
          <table class="table table-xs w-full" data-testid="cardio-ramp">
            <thead>
              <tr class="text-xs">
                <th>When</th>
                <th class="text-right">Each lift</th>
                <th class="text-right">Tue / Sun</th>
                <th class="text-right">Week</th>
              </tr>
            </thead>
            <tbody>
              @for (s of cardioRamp; track s.goal) {
                <tr [class.bg-primary/10]="s.goal === weekGoal()">
                  <th scope="row" class="font-semibold">{{ s.label }}</th>
                  <td class="text-right tabular-nums">{{ s.gymWalk }} min</td>
                  <td class="text-right tabular-nums">{{ s.cardioDay }} min</td>
                  <td class="text-right tabular-nums">{{ s.goal }} min{{ s.goal === holidayGoal ? ' floor' : '' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <p class="text-xs opacity-75 m-0">Minutes are for the walk after each lift, and for Tuesday and Sunday each. Walk briskly and log it as Brisk walk. Gentle walks are saved but not counted toward the goal.</p>
      </div>
    </section>

    <section class="card bg-base-100 border border-base-300 shadow-xs" id="plan-quarters">
      <div class="card-body p-4 gap-2">
        <h2 class="text-base font-bold m-0">2027 quarters</h2>
        @for (b of blocks; track b.quarter) {
          <div
            class="flex flex-col px-2.5 py-2 rounded-lg"
            [class.bg-primary/10]="activeQuarter() === b.quarter"
          >
            <div class="flex items-baseline justify-between gap-2 flex-wrap">
              <strong class="text-sm font-semibold">{{ b.label }} · {{ b.title }}</strong>
              <span class="text-xs opacity-75">{{ b.cardioRange }}</span>
            </div>
            <span class="text-sm opacity-85">{{ b.focus }}</span>
          </div>
        }
      </div>
    </section>

    <section class="card bg-base-100 border border-base-300 shadow-xs" id="plan-gym">
      <div class="card-body p-4 gap-3">
        <div class="flex items-baseline justify-between gap-2 flex-wrap">
          <h2 class="text-base font-bold m-0">{{ selectedSplitDef().title }}</h2>
          <span class="text-xs opacity-70">{{ selectedSplitDef().time }}</span>
        </div>

        <div class="mode-switcher mode-switcher-3" role="group" aria-label="Gym workout split">
          @for (sp of gymSplitDefs; track sp.id) {
            <button
              type="button"
              class="mode-pill mode-gym"
              [attr.data-plan-split]="sp.id"
              [attr.aria-pressed]="'' + (selectedSplit() === sp.id)"
              (click)="selectedSplit.set(sp.id)"
            >
              <span class="mode-pill-label">{{ sp.label }}</span>
            </button>
          }
        </div>

        <p class="text-xs opacity-75 m-0">
          {{ selectedSplitDef().subtitle }}. 3 gym days a week, cardio building to 150 min/wk (85% annual target: 135 visits, 45 weeks on target).
        </p>

        <div class="overflow-x-auto">
          <table class="table table-xs w-full">
            <tbody>
              @for (e of selectedSplitExercises(); track e.id) {
                <tr>
                  <th scope="row" class="font-semibold align-top">{{ e.name }}</th>
                  <td class="opacity-80">
                    <span class="inline-flex items-center gap-1.5">
                      <wt-muscle-map [focus]="e.focus" />
                      <span>{{ e.focus }}</span>
                    </span>
                    <div class="flex items-center gap-2.5 flex-wrap mt-0.5">
                      <a
                        class="link ext-link text-xs"
                        [href]="vUrl(e)"
                        target="_blank"
                        rel="noopener noreferrer"
                        [attr.aria-label]="'Watch ' + e.name + ' video'"
                      >Video ↗</a>
                      <a
                        class="link ext-link text-xs"
                        [href]="gUrl(e)"
                        target="_blank"
                        rel="noopener noreferrer"
                        [attr.aria-label]="'View ' + e.name + ' animated GIF'"
                      >GIF ↗</a>
                    </div>
                  </td>
                  <td class="text-right align-top tabular-nums whitespace-nowrap">{{ targetText(e) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <h3 class="text-sm font-bold mt-2 m-0">Each gym visit</h3>
        <ul class="list-disc pl-5 text-sm space-y-1 m-0">
          @for (note of gymNotes; track note) {
            <li>{{ note }}</li>
          }
        </ul>
      </div>
    </section>

    <section class="card bg-base-100 border border-base-300 shadow-xs" id="plan-progression">
      <div class="card-body p-4 gap-2">
        <h2 class="text-base font-bold m-0">How weight progression works</h2>
        <ul class="list-disc pl-5 text-sm space-y-1 m-0">
          @for (note of progressionNotes; track note) {
            <li>{{ note }}</li>
          }
        </ul>
      </div>
    </section>

    <section class="card bg-base-100 border border-base-300 shadow-xs" id="plan-missed">
      <div class="card-body p-4 gap-2">
        <h2 class="text-base font-bold m-0">Missed days &amp; busy weeks</h2>
        <ul class="list-disc pl-5 text-sm space-y-1 m-0">
          @for (note of missedDayNotes; track note) {
            <li>{{ note }}</li>
          }
        </ul>
      </div>
    </section>

    <section class="card bg-base-100 border border-base-300 shadow-xs" id="plan-swap">
      <div class="card-body p-4 gap-3">
        <h2 class="text-base font-bold m-0">Alternates and home swaps</h2>
        <p class="text-sm opacity-75 m-0">
          Tap Swap on an exercise during your workout to pick another machine or a no-equipment home swap in the same family, or use Switch to home on Today for a full-body bodyweight session. Each alternate keeps its own history.
        </p>

        @for (fam of swapFamilies; track fam.family.id) {
          <div class="pt-2 border-t border-base-300 first-of-type:border-t-0 first-of-type:pt-0">
            <h3 class="text-sm font-bold m-0">{{ fam.family.name }}</h3>
            @if (fam.family.family) {
              <p class="text-xs opacity-70 m-0">{{ fam.family.family }}</p>
            }
            <ul class="list-disc pl-5 text-sm space-y-1 mt-1.5 m-0">
              @for (a of fam.alternates; track a.id) {
                <li>
                  <span>{{ a.name }}{{ a.home ? ' (manual · home)' : '' }}{{ a.fallback ? ' (' + a.fallback + ')' : '' }}: {{ a.how }} </span>
                  <a
                    class="link ext-link text-xs"
                    [href]="vUrl(a)"
                    target="_blank"
                    rel="noopener noreferrer"
                    [attr.aria-label]="'Watch ' + a.name + ' video'"
                  >Video ↗</a>
                  <span> · </span>
                  <a
                    class="link ext-link text-xs"
                    [href]="gUrl(a)"
                    target="_blank"
                    rel="noopener noreferrer"
                    [attr.aria-label]="'View ' + a.name + ' animated GIF'"
                  >GIF ↗</a>
                </li>
              }
            </ul>
          </div>
        }
      </div>
    </section>

    <section class="card bg-base-100 border border-base-300 shadow-xs" id="plan-warm">
      <div class="card-body p-4 gap-3">
        <h2 class="text-base font-bold m-0">Warm-up and stretching</h2>
        @for (sec of routineSections; track sec.key) {
          <div class="pt-2 border-t border-base-300 first-of-type:border-t-0 first-of-type:pt-0">
            <h3 class="text-sm font-bold m-0">{{ sec.label }}</h3>
            <ul class="list-disc pl-5 text-sm space-y-1 mt-1.5 m-0">
              @for (s of sec.steps; track s.id) {
                <li>{{ s.text }}: {{ s.detail }}</li>
              }
            </ul>
          </div>
        }
      </div>
    </section>

    <section class="card bg-base-100 border border-base-300 shadow-xs" id="plan-cardio">
      <div class="card-body p-4 gap-2">
        <h2 class="text-base font-bold m-0">Cardio and heart rate</h2>
        <ul class="list-disc pl-5 text-sm space-y-1 m-0">
          @for (note of cardioNotes; track note) {
            <li>{{ note }}</li>
          }
        </ul>
      </div>
    </section>

    <section class="card bg-base-100 border border-base-300 shadow-xs" id="plan-food">
      <div class="card-body p-4 gap-2">
        <h2 class="text-base font-bold m-0">Food habits</h2>
        <ul class="list-disc pl-5 text-sm space-y-1 m-0">
          @for (note of foodNotes; track note) {
            <li>{{ note }}</li>
          }
        </ul>
      </div>
    </section>

    <section class="card bg-base-100 border border-base-300 shadow-xs">
      <div class="card-body p-4 gap-2">
        <h2 class="text-base font-bold m-0">Follow-up</h2>
        <p class="text-sm m-0">{{ followUp }}</p>
      </div>
    </section>

    <section class="card bg-warning/15 border border-warning/30 shadow-xs">
      <div class="card-body p-4 gap-2">
        <h2 class="text-base font-bold m-0">Safety</h2>
        <p class="text-sm m-0">{{ safety }}</p>
        <p class="text-sm m-0">{{ checkFirst }}</p>
      </div>
    </section>
  `,
})
export class PlanPageComponent {
  readonly state = inject(WorkoutStateService);

  readonly jumps = [
    { id: 'plan-schedule', label: 'Schedule' },
    { id: 'plan-quarters', label: 'Quarters' },
    { id: 'plan-gym', label: 'Gym' },
    { id: 'plan-progression', label: 'Progression' },
    { id: 'plan-missed', label: 'Missed days' },
    { id: 'plan-swap', label: 'Alternates' },
    { id: 'plan-warm', label: 'Warm-up' },
    { id: 'plan-cardio', label: 'Cardio' },
    { id: 'plan-food', label: 'Food' },
  ];

  readonly cardioRamp = CARDIO_RAMP_2027;
  readonly holidayGoal = HOLIDAY_CARDIO_GOAL;

  /** The plan as it applies this week, or in the first 2027-plan week before it starts. */
  private readonly planDate = computed(() => {
    const today = this.state.today();
    return is2027Plan(today) ? today : PLAN_2027_START;
  });
  readonly weekGoal = computed(() => weekCardioGoal(mondayOf(this.planDate())));
  readonly scheduleRows = computed(() =>
    SCHEDULE_ORDER.map(d => {
      const plan = scheduleForDate(this.planDate(), d);
      const name = SHORT_WEEKDAY.format(fromIso(addDays('2026-11-09', (d + 6) % 7)));
      return { dayIndex: d, dayName: name, title: plan.title, time: plan.time };
    }),
  );

  readonly blocks = BLOCKS_2027;
  readonly exercises = EXERCISES;
  readonly selectedSplit = signal<GymSplit>((() => {
    const mode = scheduledModeFor(this.state.today());
    return isGymMode(mode) ? mode : 'full-body';
  })());
  readonly gymSplitDefs = WORKOUT_MODES.filter(
    (m): m is typeof WORKOUT_MODES[number] & { id: GymSplit } => m.kind === 'gym',
  );
  readonly selectedSplitDef = computed(() => workoutModeById(this.selectedSplit()));
  readonly selectedSplitExercises = computed<MoveDef[]>(() =>
    SPLIT_EXERCISES[this.selectedSplit()]
      .map(id => moveById(id))
      .filter((m): m is MoveDef => Boolean(m)),
  );
  readonly gymNotes = GYM_NOTES;
  readonly progressionNotes = PROGRESSION_NOTES;
  readonly missedDayNotes = MISSED_DAY_NOTES;
  readonly cardioNotes = CARDIO_NOTES;
  readonly foodNotes = FOOD_NOTES;
  readonly followUp = FOLLOW_UP;
  readonly safety = SAFETY;
  readonly checkFirst = CHECK_FIRST;

  readonly swapFamilies = ALL_FAMILIES.map(f => ({ family: f, alternates: alternatesOf(f) })).filter(
    x => x.alternates.length > 0,
  );

  readonly routineSections: Array<{ key: RoutineKey; label: string; steps: typeof ROUTINES['gym-pre']['steps'] }> = (
    [
      ['upper-pre', 'Upper-body warm-up'],
      ['upper-post', 'Upper-body cool-down'],
      ['lower-pre', 'Lower-body warm-up'],
      ['lower-post', 'Lower-body cool-down'],
      ['gym-pre', 'Full-body warm-up'],
      ['gym-post', 'Gym cool-down and stretch'],
      ['cardio-pre', 'Cardio warm-up'],
      ['cardio-post', 'Cardio cool-down and stretch'],
    ] as const
  ).map(([key, label]) => ({ key, label, steps: ROUTINES[key].steps }));

  readonly todayWeekday = computed(() => weekdayOf(this.state.today()));
  readonly activeQuarter = computed(() => {
    const today = this.state.today();
    const block = blockOfDate(today);
    if (block) return block.quarter;
    return is2027Plan(today) && today < '2027-01-01' ? 1 : 0;
  });

  vUrl(item: MoveDef): string {
    return videoUrl(item);
  }

  gUrl(item: MoveDef): string {
    return gifUrl(item);
  }

  targetText(item: MoveDef): string {
    return target({ ...item, sets: plannedSetsFor(item, PLAN_2027_START) });
  }

  jumpTo(id: string): void {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
