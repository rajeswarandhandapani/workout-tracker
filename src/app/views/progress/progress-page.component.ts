import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DayCellComponent } from '../../components/day-cell.component';
import { dayLetter, shortDate } from '../../kit/dates';
import {
  addDays,
  exerciseHistory,
  programRows2026,
  programTotals,
  progressPeriodFor,
  quarterRows,
  weekDates,
  yearMonthRows,
  yearRows,
} from '../../domain/logic';
import type { ExerciseHistoryPoint, MoveDef, QuarterId, WeekRow } from '../../domain/models';
import {
  BLOCKS_2027,
  CARDIO_GOAL,
  EXERCISES,
  GYM_PER_WEEK,
  GYM_SPLITS,
  consistencyGoal,
} from '../../domain/plan';
import { WorkoutStateService } from '../../services/workout-state.service';
import { ExerciseLineChartComponent } from './exercise-line-chart.component';
import { MonthlyBarsChartComponent } from './monthly-bars-chart.component';
import { WeeklyBarsChartComponent } from './weekly-bars-chart.component';

type ProgressPeriod = '2027' | 'Q1' | 'Q2' | 'Q3' | 'Q4' | '2026';

const PERIOD_TABS: ReadonlyArray<{ id: ProgressPeriod; label: string }> = [
  { id: '2027', label: '2027' },
  { id: 'Q1', label: 'Q1' },
  { id: 'Q2', label: 'Q2' },
  { id: 'Q3', label: 'Q3' },
  { id: 'Q4', label: 'Q4' },
  { id: '2026', label: '2026' },
];

@Component({
  selector: 'wt-progress-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DayCellComponent,
    WeeklyBarsChartComponent,
    MonthlyBarsChartComponent,
    ExerciseLineChartComponent,
  ],
  template: `
    <h1 class="text-xl font-bold tracking-tight">Progress</h1>

    @if (!state.settings().startDate) {
      <section class="card bg-base-100 border border-base-300 shadow-xs">
        <div class="card-body p-4">
          <p class="text-sm m-0">Choose a start date on the Today screen to begin.</p>
        </div>
      </section>
    } @else {
      <div
        class="flex flex-wrap gap-1.5"
        role="tablist"
        aria-label="Progress period"
        data-testid="progress-period"
      >
        @for (tab of periodTabs(); track tab.id) {
          <button
            type="button"
            role="tab"
            class="btn btn-sm rounded-full"
            [class.btn-primary]="period() === tab.id"
            [class.btn-outline]="period() !== tab.id"
            [attr.aria-selected]="'' + (period() === tab.id)"
            [attr.data-period]="tab.id"
            (click)="pickedPeriod.set(tab.id)"
          >{{ tab.label }}</button>
        }
      </div>

      <div class="grid grid-cols-3 max-[480px]:grid-cols-2 gap-2.5">
        <div class="card bg-base-100 border border-base-300 shadow-xs">
          <div class="card-body p-3 gap-1">
            <span class="text-xs opacity-75">{{ gymGoalLabel() }}</span>
            <b class="text-lg tabular-nums" data-testid="total-gym">{{ totals().gym }} of {{ gymGoalTotal() }}</b>
            <progress class="progress progress-info w-full" [value]="totals().gym" [max]="gymGoalTotal()"></progress>
          </div>
        </div>

        <div class="card bg-base-100 border border-base-300 shadow-xs">
          <div class="card-body p-3 gap-1">
            <span class="text-xs opacity-75">Cardio minutes</span>
            <b class="text-lg tabular-nums" data-testid="total-cardio">{{ totals().cardio }}</b>
            <progress class="progress progress-cardio w-full" [value]="totals().cardio" [max]="cardioGoalTotal()"></progress>
          </div>
        </div>

        <div class="card bg-base-100 border border-base-300 shadow-xs max-[480px]:col-span-2">
          <div class="card-body p-3 gap-1">
            <span class="text-xs opacity-75">{{ goalWeeksLabel() }}</span>
            <b class="text-lg tabular-nums" data-testid="total-goal-weeks">{{ totals().goalWeeks }} of {{ goalWeeksTotal() }}</b>
            <progress class="progress progress-success w-full" [value]="totals().goalWeeks" [max]="goalWeeksTotal()"></progress>
          </div>
        </div>
      </div>

      @if (period() === '2027') {
        <section class="card bg-base-100 border border-base-300 shadow-xs">
          <div class="card-body p-4 gap-3">
            <div class="flex items-baseline justify-between gap-2 flex-wrap">
              <h2 class="text-base font-bold m-0">2027 cardio minutes by month</h2>
              <span class="text-xs opacity-75">Target ramps 100 → 125 → 150 min/wk</span>
            </div>
            <wt-monthly-bars-chart
              [rows]="monthRows()"
              [year]="2027"
              [currentMonth]="currentMonthKey()"
            />
            <p class="text-xs opacity-75 m-0">Months use calendar dates. The totals above and the quarters use full weeks, Dec 27, 2026 – Jan 1, 2028.</p>

            <details>
              <summary class="text-xs opacity-75 cursor-pointer">Show as a table</summary>
              <div class="overflow-x-auto mt-2">
                <table class="table table-xs w-full">
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th class="text-right">Gym</th>
                      <th class="text-right">Cardio min</th>
                      <th class="text-right">Sets</th>
                      <th class="text-right">Active days</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (m of monthRows(); track m.month) {
                      <tr>
                        <td>{{ m.label }}</td>
                        <td class="text-right tabular-nums">{{ m.gym }}</td>
                        <td class="text-right tabular-nums">{{ m.cardio }}</td>
                        <td class="text-right tabular-nums">{{ m.sets }}</td>
                        <td class="text-right tabular-nums">{{ m.activeDays }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        </section>

        <section class="card bg-base-100 border border-base-300 shadow-xs">
          <div class="card-body p-4 gap-3">
            <h2 class="text-base font-bold m-0">2027 quarters</h2>
            <div class="grid grid-cols-2 max-[480px]:grid-cols-1 gap-2.5">
              @for (q of quarterSummaries(); track q.block.quarter) {
                <button
                  type="button"
                  class="card bg-base-200/60 hover:bg-base-200 border border-base-300 text-left transition-colors"
                  (click)="pickedPeriod.set(q.block.label === 'Q1' ? 'Q1' : q.block.label === 'Q2' ? 'Q2' : q.block.label === 'Q3' ? 'Q3' : 'Q4')"
                >
                  <div class="card-body p-3 gap-1">
                    <div class="flex items-center justify-between gap-2">
                      <strong class="text-sm font-bold">{{ q.block.label }} · {{ q.block.title }}</strong>
                      <span class="text-xs opacity-70">{{ q.block.cardioRange }}</span>
                    </div>
                    <p class="text-xs opacity-80 m-0 tabular-nums">
                      {{ q.totals.gym }}/{{ q.gymGoal }} gym · {{ q.totals.cardio }} cardio min · {{ q.totals.goalWeeks }}/{{ q.weeksGoal }} wk goal
                    </p>
                  </div>
                </button>
              }
            </div>
          </div>
        </section>
      } @else {
        @if (activeBlock(); as block) {
          <section class="card bg-base-100 border border-base-300 shadow-xs" data-testid="quarter-banner">
            <div class="card-body p-3.5 gap-1">
              <div class="flex items-baseline justify-between gap-2 flex-wrap">
                <h2 class="text-base font-bold m-0">{{ block.label }} 2027 · {{ block.title }}</h2>
                <span class="text-xs opacity-75">{{ weekRange() }} · {{ block.cardioRange }}</span>
              </div>
              <p class="text-xs opacity-80 m-0">{{ block.focus }}</p>
            </div>
          </section>
        }

        <section class="half card bg-base-100 border border-base-300 shadow-xs">
          <div class="card-body p-4 gap-3">
            <h2 class="text-base font-bold m-0">{{ calendarHeading() }}</h2>

            <div class="calendar">
              <span></span>
              @for (d of headerDates(); track $index) {
                <span class="text-xs opacity-70 text-center">{{ letterOf(d) }}</span>
              }
              @for (r of rows(); track r.week) {
                <span
                  class="text-xs text-center tabular-nums"
                  [class.font-bold]="r.week === currentWeek()"
                  [class.opacity-70]="r.week !== currentWeek()"
                >{{ r.week }}</span>
                @for (d of weekOf(r.weekStart); track $index) {
                  <wt-day-cell [iso]="d" class="w-full" />
                }
              }
            </div>

            <div class="flex flex-wrap gap-x-4 gap-y-1.5 text-xs opacity-80">
              <span class="inline-flex items-center gap-1.5">
                <i class="cell mini" data-s="gym">G</i>Gym
              </span>
              <span class="inline-flex items-center gap-1.5">
                <i class="cell mini" data-s="cardio">C</i>Cardio
              </span>
              <span class="inline-flex items-center gap-1.5">
                <i class="cell mini" data-s="both"><span class="g">G</span><span class="c">C</span></i>Both
              </span>
              <span class="inline-flex items-center gap-1.5">
                <i class="cell mini" data-s="rest">R</i>Rest
              </span>
              <span class="inline-flex items-center gap-1.5">
                <i class="cell mini" data-s="missed">–</i>Missed
              </span>
            </div>
            <p class="text-xs opacity-75 m-0">Tap a past day to open or change it.</p>
          </div>
        </section>

        <section class="half card bg-base-100 border border-base-300 shadow-xs">
          <div class="card-body p-4 gap-3">
            <h2 class="text-base font-bold m-0">Cardio minutes per week</h2>
            <wt-weekly-bars-chart [rows]="rows()" [goal]="cardioGoal" [currentWeek]="currentWeek()" />

            <details>
              <summary class="text-xs opacity-75 cursor-pointer">Show as a table</summary>
              <div class="overflow-x-auto mt-2">
                <table class="table table-xs w-full">
                  <thead>
                    <tr>
                      <th>Week</th>
                      <th>From</th>
                      <th class="text-right">Cardio min</th>
                      @if (hasSteppedGoals()) {
                        <th class="text-right">Goal</th>
                      }
                      <th class="text-right">Gym visits</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of rows(); track r.week) {
                      <tr>
                        <td>{{ r.week }}</td>
                        <td>{{ formatShort(r.weekStart) }}</td>
                        <td class="text-right tabular-nums">{{ r.cardio }}</td>
                        @if (hasSteppedGoals()) {
                          <td class="text-right tabular-nums opacity-75">{{ r.goal ?? cardioGoal }}</td>
                        }
                        <td class="text-right tabular-nums">{{ r.gym }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        </section>
      }

      <section class="card bg-base-100 border border-base-300 shadow-xs">
        <div class="card-body p-4 gap-3">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <h2 class="text-base font-bold m-0">{{ chartTitle() }}</h2>
            <div class="flex items-center gap-2 flex-wrap max-w-full">
              <div class="join" role="group" aria-label="Exercise history range">
                <button
                  type="button"
                  class="btn btn-xs join-item"
                  [class.btn-primary]="exerciseScope() === 'all'"
                  [class.btn-outline]="exerciseScope() !== 'all'"
                  [attr.aria-pressed]="'' + (exerciseScope() === 'all')"
                  (click)="exerciseScope.set('all')"
                >All time</button>
                <button
                  type="button"
                  class="btn btn-xs join-item"
                  [class.btn-primary]="exerciseScope() === '2027'"
                  [class.btn-outline]="exerciseScope() !== '2027'"
                  [attr.aria-pressed]="'' + (exerciseScope() === '2027')"
                  (click)="exerciseScope.set('2027')"
                >2027</button>
              </div>
              <select
                class="select select-bordered select-sm max-w-[220px]"
                aria-label="Exercise"
                [value]="activeExercise().id"
                (change)="onExercisePick($event)"
              >
                @for (opt of exerciseOptions(); track opt.id) {
                  <option [value]="opt.id" [selected]="opt.id === activeExercise().id">{{ opt.name }}</option>
                }
              </select>
            </div>
          </div>

          @if (historyPoints().length) {
            <wt-exercise-line-chart
              [points]="historyPoints()"
              [unit]="exerciseUnit()"
              [exercise]="activeExercise()"
            />
            <details>
              <summary class="text-xs opacity-75 cursor-pointer">Show as a table</summary>
              <div class="overflow-x-auto mt-2">
                <table class="table table-xs w-full">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Sets</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (p of reversedPoints(); track p.date) {
                      <tr>
                        <td>{{ formatShort(p.date) }}</td>
                        <td>{{ describePoint(p) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </details>
          } @else {
            <p class="text-sm opacity-75 m-0">
              @if (exerciseScope() === '2027') {
                No 2027 sets logged for {{ activeExercise().name.toLowerCase() }} yet.
              } @else {
                Finish a set of {{ activeExercise().name.toLowerCase() }} to see it here.
              }
            </p>
          }
        </div>
      </section>
    }
  `,
})
export class ProgressPageComponent {
  readonly state = inject(WorkoutStateService);
  readonly cardioGoal = CARDIO_GOAL;

  private readonly rows2026 = computed<WeekRow[]>(() => {
    const start = this.state.settings().startDate;
    return start ? programRows2026(this.state.days(), start) : [];
  });
  /** Plans that start in 2027 have no 2026 weeks, so they get no 2026 tab. */
  readonly periodTabs = computed(() =>
    this.rows2026().length ? PERIOD_TABS : PERIOD_TABS.filter(t => t.id !== '2026'),
  );

  /** Null until a tab is chosen, so the page opens on the tab that holds the current week. */
  readonly pickedPeriod = signal<ProgressPeriod | null>(null);
  readonly period = computed<ProgressPeriod>(() => {
    const picked = this.pickedPeriod() ?? progressPeriodFor(this.state.today());
    return picked === '2026' && !this.rows2026().length ? 'Q1' : picked;
  });
  readonly exerciseScope = signal<'all' | '2027'>(
    this.state.today() >= '2027-01-01' ? '2027' : 'all',
  );

  readonly activeQuarter = computed<QuarterId | null>(() => {
    const p = this.period();
    if (p === 'Q1') return 1;
    if (p === 'Q2') return 2;
    if (p === 'Q3') return 3;
    if (p === 'Q4') return 4;
    return null;
  });

  readonly activeBlock = computed(() => {
    const q = this.activeQuarter();
    return q ? BLOCKS_2027.find(b => b.quarter === q) ?? null : null;
  });

  readonly calendarHeading = computed(() => {
    const b = this.activeBlock();
    return b ? `${b.label} 2027 calendar` : `${this.rows().length}-week calendar`;
  });

  /** Quarters are whole Sunday-to-Saturday weeks, so show the dates they really cover. */
  readonly weekRange = computed(() => {
    const rows = this.rows();
    if (!rows.length) return '';
    return `${shortDate(rows[0].weekStart)} – ${shortDate(addDays(rows[rows.length - 1].weekStart, 6))}`;
  });

  readonly currentMonthKey = computed(() => this.state.today().slice(0, 7));

  readonly currentWeek = computed(() => {
    const today = this.state.today();
    return this.rows().find(r => today >= r.weekStart && today <= addDays(r.weekStart, 6))?.week ?? 0;
  });

  readonly rows = computed<WeekRow[]>(() => {
    const p = this.period();
    const days = this.state.days();
    if (p === '2027') return yearRows(days, 2027);
    const q = this.activeQuarter();
    if (q) return quarterRows(days, 2027, q);
    return this.rows2026();
  });

  readonly monthRows = computed(() => yearMonthRows(this.state.days(), 2027));

  readonly quarterSummaries = computed(() =>
    BLOCKS_2027.map(block => {
      const qRows = quarterRows(this.state.days(), 2027, block.quarter);
      return {
        block,
        weeks: qRows.length,
        gymGoal: consistencyGoal(qRows.length * GYM_PER_WEEK),
        weeksGoal: consistencyGoal(qRows.length),
        totals: programTotals(qRows),
      };
    }),
  );

  readonly hasSteppedGoals = computed(
    () => new Set(this.rows().map(r => r.goal ?? CARDIO_GOAL)).size > 1,
  );

  readonly is2027Period = computed(() => this.period() !== '2026');
  readonly gymGoalLabel = computed(() => (this.is2027Period() ? 'Gym visits (85%)' : 'Gym visits'));
  readonly goalWeeksLabel = computed(() =>
    this.is2027Period()
      ? 'Weeks on target (85%)'
      : this.hasSteppedGoals()
        ? 'Weeks on target'
        : `Weeks at ${CARDIO_GOAL}+ min`,
  );

  readonly totals = computed(() => programTotals(this.rows()));
  readonly gymGoalTotal = computed(() => {
    const full = this.rows().length * GYM_PER_WEEK;
    return this.is2027Period() ? consistencyGoal(full) : full;
  });
  readonly goalWeeksTotal = computed(() => {
    const full = this.rows().length;
    return this.is2027Period() ? consistencyGoal(full) : full;
  });
  readonly cardioGoalTotal = computed(() => {
    const full = this.rows().reduce((sum, r) => sum + (r.goal ?? CARDIO_GOAL), 0);
    return this.is2027Period() ? consistencyGoal(full) : full;
  });
  readonly headerDates = computed(() => (this.rows().length ? weekDates(this.rows()[0].weekStart) : []));

  readonly activeExercise = computed<MoveDef>(
    () => this.state.findMove(this.state.selectedExercise()) || EXERCISES[0],
  );

  readonly exerciseOptions = computed<MoveDef[]>(() => {
    const days = this.state.days();
    const map = new Map<string, MoveDef>();
    for (const split of GYM_SPLITS) {
      for (const id of this.state.routineIdsFor(split)) {
        const m = this.state.findMove(id);
        if (m) map.set(m.id, m);
      }
    }
    const cur = this.activeExercise();
    map.set(cur.id, cur);
    for (const m of this.state.allMoves()) {
      if (exerciseHistory(days, m).length) map.set(m.id, m);
    }
    return [...map.values()];
  });

  readonly historyPoints = computed(() => {
    const all = exerciseHistory(this.state.days(), this.activeExercise());
    return this.exerciseScope() === '2027' ? all.filter(p => p.date.startsWith('2027-')) : all;
  });
  readonly reversedPoints = computed(() => [...this.historyPoints()].reverse());
  readonly exerciseUnit = computed(() => (this.activeExercise().weighted ? 'lb' : this.activeExercise().unit));
  readonly chartTitle = computed(() => {
    const ex = this.activeExercise();
    return ex.weighted ? 'Heaviest set' : ex.unit === 'sec' ? 'Longest hold' : 'Most reps';
  });

  letterOf(iso: string): string {
    return dayLetter(iso);
  }

  weekOf(weekStart: string): string[] {
    return weekDates(weekStart);
  }

  formatShort(iso: string): string {
    return shortDate(iso);
  }

  onExercisePick(event: Event): void {
    this.state.selectedExercise.set((event.target as HTMLSelectElement).value);
  }

  describePoint(p: ExerciseHistoryPoint): string {
    const ex = this.activeExercise();
    return p.sets
      .map(s => (ex.weighted ? `${s.weight} lb${ex.assisted ? ' assist' : ''} × ${s.value}` : `${s.value} ${ex.unit}`))
      .join(', ');
  }
}
