import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { shortDate } from '../../kit/dates';
import { ToastService } from '../../kit/toast.service';
import { DayCellComponent } from '../../components/day-cell.component';
import {
  activeGymSplitFor,
  addDays,
  cardioOf,
  cleanSettings,
  dayExerciseIds,
  daysSinceLastGym,
  effectiveModeFor,
  effectivePlanFor,
  isGymMode,
  lastPerformance,
  nextWorkoutPart,
  nextMonday,
  planDone,
  programWeek,
  scheduledModeFor,
  setCountFor,
  setsDone,
  weekCardioGoal,
  weekDates,
  withSplitRoutine,
  type WorkoutPart,
  yearWeekNumber,
} from '../../domain/logic';
import type { CustomKind, DayMode, GymSplit, MoveDef, WorkoutDay } from '../../domain/models';
import {
  CARDIO_GOAL,
  CHECK_FIRST,
  CUSTOM_KINDS,
  GYM_PER_WEEK,
  PLAN_2027_START,
  ROUTINES,
  type RoutineKey,
  SAFETY,
  WEEKS,
  WORKOUT_MODES,
  blockOfDate,
  homeMoveFor,
  is2027Plan,
  phaseOf,
  workoutModeById,
} from '../../domain/plan';
import { dayLetter, longDate, mondayOf } from '../../kit/dates';
import { WorkoutStateService } from '../../services/workout-state.service';
import { CardioCardComponent } from './cardio-card.component';
import { ExerciseModalComponent } from './exercise-modal.component';
import { ExerciseTileComponent } from './exercise-tile.component';
import { RoutineCardComponent } from './routine-card.component';

@Component({
  selector: 'wt-today-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    DayCellComponent,
    RoutineCardComponent,
    ExerciseTileComponent,
    ExerciseModalComponent,
    CardioCardComponent,
  ],
  template: `
    @if (!state.settings().startDate) {
      <h1 class="text-2xl font-bold tracking-tight">Start your 12 weeks</h1>

      <section class="card bg-base-100 border border-base-300 shadow-xs">
        <div class="card-body p-4 gap-3">
          <p class="text-sm m-0">
            Three gym days, three cardio days and one rest day each week, with your weights and minutes saved as you go.
          </p>
          <label class="flex flex-col gap-1">
            <span class="text-xs opacity-75">Week 1 starts</span>
            <input
              #setupDateInput
              type="date"
              class="input input-bordered w-full min-h-11"
              aria-label="Plan start date"
              [value]="setupDate()"
              (input)="setupDate.set($any($event.target).value)"
            />
          </label>
          <p class="text-xs opacity-75 m-0">Weeks run Monday to Sunday. Your logs are saved on this device and synced to your account.</p>
          <button type="button" class="btn btn-primary min-h-11" (click)="startPlan()">Start the plan</button>
        </div>
      </section>

      <section class="card bg-warning/15 border border-warning/30 shadow-xs">
        <div class="card-body p-4 gap-2">
          <h2 class="text-base font-bold m-0">Before you begin</h2>
          <p class="text-sm m-0">{{ checkFirst }}</p>
          <p class="text-sm m-0">{{ safety }}</p>
        </div>
      </section>
    } @else {
      <div class="day-head">
        <div class="flex-1 min-w-0">
          <h1 class="day-title">
            {{ isToday() ? 'Today, ' + formatShort(activeDate()) : formatLong(activeDate()) }}
          </h1>
          <p class="part-note m-0">{{ weekLine() }}</p>
          @if (!isToday()) {
            <button type="button" class="text-btn day-back" (click)="state.openDate(state.today())">Back to today</button>
          }
        </div>
        <button type="button" class="day-arrow" aria-label="Previous day" (click)="shiftDate(-1)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <button
          type="button"
          class="day-arrow"
          aria-label="Next day"
          [disabled]="activeDate() >= state.today()"
          (click)="shiftDate(1)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
        </button>
      </div>

      <div class="strip">
        @for (d of weekDays(); track $index) {
          <div class="flex flex-col items-center gap-1">
            <span class="part-note">{{ letterOf(d) }}</span>
            <wt-day-cell [iso]="d" [selected]="d === activeDate()" [showDay]="true" class="w-full" />
          </div>
        }
      </div>

      <div class="week-stats">
        <div>
          <div class="week-stat">
            <span>Cardio</span>
            <span data-testid="week-cardio"><b>{{ weekSum().cardio }}</b> of {{ weekGoal() }} min</span>
          </div>
          <progress
            class="progress week-bar week-bar-cardio"
            [value]="weekSum().cardio"
            [max]="weekGoal()"
            aria-label="Cardio minutes this week"
          ></progress>
        </div>
        <div>
          <div class="week-stat">
            <span>Gym</span>
            <span data-testid="week-gym"><b>{{ weekSum().gym }}</b> of {{ gymPerWeek }} visits</span>
          </div>
          <progress
            class="progress week-bar week-bar-gym"
            [value]="weekSum().gym"
            [max]="gymPerWeek"
            aria-label="Gym visits this week"
          ></progress>
        </div>
      </div>

      <section class="workout-card" data-testid="day-mode-card">
        <div class="workout-head">
          <div class="flex items-center gap-2">
            <div class="flex-1 min-w-0">
              <h2 class="workout-title" data-testid="plan-title">{{ dayTitle() }}</h2>
              <p class="part-note m-0">{{ daySubtitle() }}</p>
              @if (switchedFrom(); as from) {
                <p class="part-note m-0" data-testid="plan-caption">Switched from {{ from }}</p>
              }
            </div>
            @if (isPlanDone()) {
              <span class="badge badge-success font-semibold" data-testid="plan-done-badge">Done</span>
            }
            <button
              type="button"
              class="text-btn"
              aria-controls="mode-switcher"
              aria-label="Change workout type"
              [attr.aria-expanded]="'' + modeOpen()"
              (click)="modeOpen.set(!modeOpen())"
            >Change</button>
          </div>

          @if (modeOpen()) {
            <div
              id="mode-switcher"
              class="mode-switcher"
              role="group"
              aria-label="Workout type for this day"
              data-testid="mode-switcher"
            >
              @for (m of workoutModes; track m.id) {
                <button
                  type="button"
                  class="mode-pill"
                  [class.mode-cardio]="m.kind === 'cardio'"
                  [class.mode-gym]="m.kind === 'gym'"
                  [attr.data-mode]="m.id"
                  [attr.aria-pressed]="'' + (activeMode() === m.id && !day().rest)"
                  [attr.aria-label]="m.label + (m.id === scheduledMode() ? ' (scheduled)' : '')"
                  (click)="selectMode(m.id)"
                >
                  <span class="mode-pill-label">{{ m.shortLabel }}</span>
                  @if (m.id === scheduledMode() && activeMode() !== m.id) {
                    <span class="mode-dot" aria-hidden="true"></span>
                  }
                </button>
              }
            </div>
          }

          @if (showGym()) {
            <!-- Before the first set this is only read out, to keep the card short. -->
            <div [class]="gymDoneSets() > 0 ? 'set-progress' : 'sr-only'">
              <progress
                class="progress progress-success"
                aria-label="Gym workout sets completed"
                [value]="gymDoneSets()"
                [max]="gymTotalSets() || 1"
              ></progress>
              <span class="part-note" data-testid="set-count">{{ gymDoneSets() }} of {{ gymTotalSets() }} sets</span>
            </div>
          }

          @if (returnTip(); as tip) {
            <p class="text-sm bg-info/15 border border-info/30 rounded-lg px-2.5 py-2 m-0" data-testid="return-tip">{{ tip }}</p>
          }

          @if (nextPart()) {
            <button type="button" class="main-btn" data-testid="next-step" (click)="goToNextPart()">{{ nextLabel() }}</button>
          }
        </div>

        @if (preRoutineKey(); as pk) {
          <wt-routine-card #warmUp [day]="day()" [routineKey]="pk" />
        }

        @if (plan().kind === 'cardio') {
          @if (showCardio()) {
            <wt-cardio-card [day]="day()" [plan]="plan()" />
          }
          @if (showGym()) {
            <ng-container [ngTemplateOutlet]="exerciseList" />
          }
        } @else {
          @if (showGym()) {
            <ng-container [ngTemplateOutlet]="exerciseList" />
          }
          @if (showCardio()) {
            <wt-cardio-card [day]="day()" [plan]="plan()" />
          }
        }

        @if (postRoutineKey(); as pk) {
          <wt-routine-card #coolDown [day]="day()" [routineKey]="pk" />
        }
      </section>

      <ng-template #exerciseList>
        @if (plan().kind !== 'gym') {
          <h3 class="workout-part part-title extra-title" data-testid="gym-title">{{ gymSectionTitle() }}</h3>
        }
        @for (slot of slots(); track slot.id) {
          <wt-exercise-tile
            [day]="day()"
            [slot]="slot"
            [next]="nextPart() === 'exercise' && gymDoneSets() > 0 && nextExercise()?.id === slot.id"
            (open)="openExercise(slot.id)"
          />
        } @empty {
          <p class="workout-part text-sm m-0 px-3.5 py-3">No exercises for this day. Add one below.</p>
        }
      </ng-template>

      <div class="flex flex-wrap gap-2 empty:hidden">
        @if (showGym()) {
          <button
            type="button"
            class="btn btn-outline min-h-11"
            [attr.aria-expanded]="'' + addPanelOpen()"
            (click)="addPanelOpen.set(!addPanelOpen())"
          >Add exercise</button>
          @if (canSwapToHome()) {
            <button type="button" class="btn btn-outline min-h-11" data-testid="home-workout-btn" (click)="swapAllToHome()">Switch to home</button>
          }
          @if (canRestoreGym()) {
            <button type="button" class="btn btn-outline min-h-11" data-testid="gym-workout-btn" (click)="restoreGymSwaps()">Back to gym</button>
          }
          @if (state.addingGymDate() === activeDate() && plan().kind !== 'gym' && gymDoneSets() === 0) {
            <button type="button" class="btn btn-outline min-h-11" (click)="hideExtra('gym')">Hide gym workout</button>
          }
        } @else {
          <button type="button" class="btn btn-outline min-h-11" (click)="addExtra('gym')">Add gym workout</button>
        }

        @if (!showCardio()) {
          <button type="button" class="btn btn-outline min-h-11" (click)="addExtra('cardio')">Add cardio</button>
        } @else if (state.addingCardioDate() === activeDate() && plan().kind !== 'cardio' && !(plan().kind === 'gym' && plan().minutes) && cardioList().length === 0) {
          <button type="button" class="btn btn-outline min-h-11" (click)="hideExtra('cardio')">Hide cardio</button>
        }

        @if (nothingLogged()) {
          <button type="button" class="btn btn-outline min-h-11" (click)="toggleRest()">
            {{ day().rest ? 'Undo rest day' : 'Mark as rest day' }}
          </button>
        }
      </div>

      @if (showGym() && addPanelOpen()) {
        <section class="workout-card add-panel" aria-label="Add exercise">
          <label class="flex flex-col gap-1">
            <span class="text-xs opacity-75">Add to</span>
            <select
              class="select select-bordered select-sm min-h-11 w-full"
              aria-label="Add to"
              [value]="addScope()"
              (change)="addScope.set($any($event.target).value)"
            >
              <option value="always">Every workout</option>
              <option value="today">Today only</option>
            </select>
          </label>

          @if (availableCount() > 0) {
            <label class="flex flex-col gap-1">
              <span class="text-xs opacity-75">Exercise</span>
              <select
                class="select select-bordered select-sm min-h-11 w-full"
                aria-label="Exercise to add"
                [value]="selectedAddId()"
                (change)="selectedAddId.set($any($event.target).value)"
              >
                @if (availPlan().length) {
                  <optgroup label="From the plan">
                    @for (m of availPlan(); track m.id) {
                      <option [value]="m.id">{{ m.name }}</option>
                    }
                  </optgroup>
                }
                @if (availOptional().length) {
                  <optgroup label="Optional families">
                    @for (m of availOptional(); track m.id) {
                      <option [value]="m.id">{{ m.name }}</option>
                    }
                  </optgroup>
                }
                @if (availAlternates().length) {
                  <optgroup label="Alternates">
                    @for (m of availAlternates(); track m.id) {
                      <option [value]="m.id">{{ m.name }}{{ m.home ? ' (manual · home)' : '' }}</option>
                    }
                  </optgroup>
                }
                @if (availCustom().length) {
                  <optgroup label="Your exercises">
                    @for (m of availCustom(); track m.id) {
                      <option [value]="m.id">{{ m.name }}</option>
                    }
                  </optgroup>
                }
              </select>
            </label>
            <button type="button" class="btn btn-primary min-h-11" (click)="addSelectedMove()">Add</button>
          }

          <h3 class="text-sm font-bold mt-1.5 m-0">Not listed? Create your own</h3>
          <label class="flex flex-col gap-1">
            <span class="text-xs opacity-75">Name</span>
            <input
              #newNameInput
              type="text"
              maxlength="60"
              placeholder="For example, cable crunch"
              aria-label="New exercise name"
              class="input input-bordered input-sm min-h-11 w-full"
              [value]="newMoveName()"
              (input)="newMoveName.set($any($event.target).value)"
            />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-xs opacity-75">Type</span>
            <select
              class="select select-bordered select-sm min-h-11 w-full"
              aria-label="New exercise type"
              [value]="newMoveKind()"
              (change)="newMoveKind.set($any($event.target).value)"
            >
              @for (k of customKinds; track k[0]) {
                <option [value]="k[0]">{{ k[1] }}</option>
              }
            </select>
          </label>
          <button type="button" class="btn btn-outline min-h-11" (click)="createAndAdd()">Create and add</button>
        </section>
      }

      <section>
        <div class="flex items-center justify-between gap-2 mb-1.5">
          <h2 class="part-title">Note</h2>
          <span class="part-note" data-testid="note-status">{{ noteText().trim() ? 'Saved' : '' }}</span>
        </div>
        <textarea
          rows="2"
          maxlength="2000"
          aria-label="Note for this day"
          placeholder="How did it feel? Anything to remember?"
          class="textarea textarea-bordered w-full"
          [value]="noteText()"
          (input)="onNoteInput($event)"
          (change)="onNoteInput($event)"
        ></textarea>
      </section>

      <div class="flex flex-col gap-2">
        @if (showGym()) {
          <p class="part-note m-0">Use weights that leave about 2–3 good reps in reserve. Ask gym staff to check your form on anything new.</p>
        }
        <p class="part-note m-0" data-testid="safety-note">{{ safety }}</p>
      </div>

      @if (openSlot(); as activeSlot) {
        <wt-exercise-modal
          [day]="day()"
          [slot]="activeSlot"
          [index]="openSlotIndex()"
          [total]="slots().length"
          (close)="closeExercise()"
          (prev)="stepExercise(-1)"
          (next)="stepExercise(1)"
          (slotSwapped)="openSlotId.set($event)"
          (slotRemoved)="closeExercise()"
        />
      }
    }
  `,
})
export class TodayPageComponent {
  readonly state = inject(WorkoutStateService);
  private readonly toast = inject(ToastService);

  private readonly newNameRef = viewChild<ElementRef<HTMLInputElement>>('newNameInput');

  readonly setupDate = signal(nextMonday(this.state.today()));
  readonly addPanelOpen = signal(false);
  readonly modeOpen = signal(false);
  /** Start workout was pressed, so the button moves on to the first exercise. */
  private readonly warmUpOpened = signal(false);
  private readonly warmUpRef = viewChild<RoutineCardComponent>('warmUp');
  private readonly coolDownRef = viewChild<RoutineCardComponent>('coolDown');
  private readonly cardioRef = viewChild(CardioCardComponent);
  readonly addScope = signal<'always' | 'today'>('always');
  readonly selectedAddId = signal('');
  readonly newMoveName = signal('');
  readonly newMoveKind = signal<CustomKind>('weight');
  readonly openSlotId = signal<string | null>(null);

  readonly checkFirst = CHECK_FIRST;
  readonly safety = SAFETY;
  readonly cardioGoal = CARDIO_GOAL;
  readonly gymPerWeek = GYM_PER_WEEK;
  readonly customKinds = CUSTOM_KINDS;
  readonly workoutModes = WORKOUT_MODES;

  readonly activeDate = computed(() => this.state.date());
  readonly isToday = computed(() => this.activeDate() === this.state.today());
  readonly day = computed(() => this.state.currentDay());
  readonly scheduledMode = computed<DayMode | null>(() => scheduledModeFor(this.activeDate()));
  readonly activeMode = computed<DayMode | null>(() => effectiveModeFor(this.activeDate(), this.day()));
  readonly activeGymSplit = computed<GymSplit>(() => activeGymSplitFor(this.activeDate(), this.day()));
  readonly plan = computed(() => effectivePlanFor(this.activeDate(), this.day()));
  readonly isOverridden = computed(
    () => !this.day().rest && Boolean(this.day().mode) && this.day().mode !== this.scheduledMode(),
  );
  /** The planned type, when this day was switched to another one. */
  readonly switchedFrom = computed(() => {
    if (!this.isOverridden()) return null;
    const scheduled = this.scheduledMode();
    return scheduled ? workoutModeById(scheduled).label.toLowerCase() : 'a rest day';
  });
  readonly dayTitle = computed(() => {
    if (this.day().rest) return 'Rest day';
    const p = this.plan();
    if (p.kind !== 'gym' || p.minutes == null) return p.title;
    return `${workoutModeById(this.activeGymSplit()).label} and a walk`;
  });
  readonly daySubtitle = computed(() => {
    if (this.day().rest) return 'Recovery is part of the plan.';
    const p = this.plan();
    if (p.kind !== 'gym') return p.time;
    const n = this.slots().length;
    return `${n} ${n === 1 ? 'exercise' : 'exercises'}, ${p.time}`;
  });
  readonly gymSectionTitle = computed(() => {
    const split = this.activeGymSplit();
    if (split === 'upper-body') return 'Upper-body workout';
    if (split === 'lower-body') return 'Lower-body workout';
    return 'Gym workout';
  });
  readonly weekDays = computed(() => weekDates(mondayOf(this.activeDate())));
  readonly weekGoal = computed(() => weekCardioGoal(mondayOf(this.activeDate())));
  readonly weekSum = computed(() => this.state.activeWeekSummary());
  /** One set already counts the visit, but the badge waits until only the cool-down is left. */
  readonly isPlanDone = computed(
    () => planDone(this.activeDate(), this.day()) && (this.nextPart() === null || this.nextPart() === 'cool-down'),
  );

  readonly returnGapDays = computed(() => daysSinceLastGym(this.state.days(), this.activeDate()));
  readonly returnTip = computed(() => {
    if (!this.showGym() || this.gymDoneSets() > 0) return null;
    const gap = this.returnGapDays();
    if (gap == null || gap < 7) return null;
    if (gap >= 14) {
      return `Welcome back (${gap} days off) — ease back in ~10–15% lighter for 1–2 sessions.`;
    }
    return `Welcome back (${gap} days since your last gym visit) — keep your previous weight and aim for 10 clean reps.`;
  });

  readonly weekLine = computed(() => {
    const startDate = this.state.settings().startDate;
    const d = this.activeDate();
    if (!startDate) return '';
    if (is2027Plan(d)) {
      const b = blockOfDate(d);
      if (!b && d < '2027-01-01') {
        return '2027 plan, early start';
      }
      const yr = d.slice(0, 4);
      const wk = yearWeekNumber(d);
      return b ? `${yr} · ${b.label} · Week ${wk} · ${b.title}` : `${yr} · Week ${wk}`;
    }
    if (d < startDate) return `The plan starts ${shortDate(startDate)}`;
    const week = programWeek(d, startDate);
    if (week > WEEKS) return `Week ${week}. The 12 weeks are done, so keep the routine going`;
    if (mondayOf(d) === mondayOf(PLAN_2027_START)) {
      return `Week ${week} of ${WEEKS} · 2027 plan starts ${shortDate(PLAN_2027_START)}`;
    }
    return `Week ${week} of ${WEEKS}: ${phaseOf(week)?.name ?? ''}`;
  });

  readonly gymDoneSets = computed(() => setsDone(this.day()));
  readonly cardioList = computed(() => cardioOf(this.day()));

  readonly showGym = computed(() => {
    const d = this.day();
    return !d.rest && (this.plan().kind === 'gym' || this.gymDoneSets() > 0 || this.state.addingGymDate() === d.date);
  });

  readonly showCardio = computed(() => {
    const d = this.day();
    const p = this.plan();
    return (
      this.cardioList().length > 0 ||
      (!d.rest && (p.kind === 'cardio' || (p.kind === 'gym' && Boolean(p.minutes)) || this.state.addingCardioDate() === d.date))
    );
  });

  private gymRoutinePair(): { pre: RoutineKey; post: RoutineKey } {
    const split = this.activeGymSplit();
    if (split === 'upper-body') return { pre: 'upper-pre', post: 'upper-post' };
    if (split === 'lower-body') return { pre: 'lower-pre', post: 'lower-post' };
    return { pre: 'gym-pre', post: 'gym-post' };
  }

  readonly preRoutineKey = computed<RoutineKey | null>(() => {
    const g = this.showGym();
    const c = this.showCardio();
    const steps = this.day().steps;
    const hasSteps = (key: RoutineKey) => ROUTINES[key].steps.some(s => steps?.[s.id] === true);
    const splitPre = this.gymRoutinePair().pre;
    const pickedGym: RoutineKey =
      splitPre !== 'gym-pre' && hasSteps('gym-pre') && !hasSteps(splitPre) ? 'gym-pre' : splitPre;
    if (g && c) return hasSteps('cardio-pre') && !hasSteps(pickedGym) && !hasSteps('gym-pre') ? 'cardio-pre' : pickedGym;
    if (g) return pickedGym;
    if (c) return 'cardio-pre';
    return null;
  });

  readonly postRoutineKey = computed<RoutineKey | null>(() => {
    const g = this.showGym();
    const c = this.showCardio();
    const steps = this.day().steps;
    const hasSteps = (key: RoutineKey) => ROUTINES[key].steps.some(s => steps?.[s.id] === true);
    const splitPost = this.gymRoutinePair().post;
    const pickedGym: RoutineKey =
      splitPost !== 'gym-post' && hasSteps('gym-post') && !hasSteps(splitPost) ? 'gym-post' : splitPost;
    if (g && c) return hasSteps('cardio-post') && !hasSteps(pickedGym) && !hasSteps('gym-post') ? 'cardio-post' : pickedGym;
    if (g) return pickedGym;
    if (c) return 'cardio-post';
    return null;
  });

  readonly slots = computed<MoveDef[]>(() =>
    dayExerciseIds(this.day(), this.state.activeRoutineIds())
      .map(id => this.state.findMove(id))
      .filter((m): m is MoveDef => Boolean(m)),
  );

  readonly openSlotIndex = computed(() => {
    const id = this.openSlotId();
    if (!id) return -1;
    return this.slots().findIndex(s => s.id === id);
  });

  readonly openSlot = computed<MoveDef | null>(() => {
    const idx = this.openSlotIndex();
    return idx >= 0 ? this.slots()[idx] : null;
  });

  readonly gymTotalSets = computed(() => {
    const d = this.day();
    return this.slots().reduce((n, slot) => {
      const active = (d.gym?.swaps?.[slot.id] ? this.state.findMove(d.gym.swaps[slot.id]) : undefined) || slot;
      return n + setCountFor(d, active, lastPerformance(this.state.days(), active.id, d.date));
    }, 0);
  });

  readonly availableMoves = computed<MoveDef[]>(() => {
    const d = this.day();
    const used = new Set(
      this.slots().flatMap(s => {
        const active = (d.gym?.swaps?.[s.id] ? this.state.findMove(d.gym.swaps[s.id]) : undefined) || s;
        return [s.id, active.id];
      }),
    );
    return this.state.allMoves().filter(m => !used.has(m.id));
  });

  readonly availableCount = computed(() => this.availableMoves().length);
  readonly availPlan = computed(() => this.availableMoves().filter(m => !m.slot && !m.optionalFamily && !m.custom));
  readonly availOptional = computed(() => this.availableMoves().filter(m => !m.slot && m.optionalFamily));
  readonly availAlternates = computed(() => this.availableMoves().filter(m => Boolean(m.slot)));
  readonly availCustom = computed(() => this.availableMoves().filter(m => Boolean(m.custom)));

  readonly nothingLogged = computed(() => this.gymDoneSets() === 0 && this.cardioList().length === 0);
  readonly nextExercise = computed<{ id: string; name: string; set: number } | null>(() => {
    if (!this.showGym()) return null;
    const d = this.day();
    for (const slot of this.slots()) {
      const move = this.activeSlotMove(d, slot);
      const total = setCountFor(d, move, lastPerformance(this.state.days(), move.id, d.date));
      const sets = d.gym?.sets?.[move.id] || [];
      for (let i = 0; i < total; i++) {
        if (!sets[i]?.done) return { id: slot.id, name: move.name, set: i + 1 };
      }
    }
    return null;
  });

  private routineHasSteps(key: RoutineKey | null, how: 'some' | 'every'): boolean {
    const steps = this.day().steps;
    return Boolean(key && ROUTINES[key].steps[how](s => steps?.[s.id] === true));
  }

  readonly nextPart = computed<WorkoutPart | null>(() => {
    const cardioLogged = this.cardioList().length > 0;
    const post = this.postRoutineKey();
    return nextWorkoutPart({
      // An earlier day is being filled in afterwards, so it goes straight to logging.
      started:
        !this.isToday() || this.warmUpOpened() || !this.nothingLogged() || this.routineHasSteps(this.preRoutineKey(), 'some'),
      hasWarmUp: this.preRoutineKey() !== null,
      exerciseLeft: this.nextExercise() !== null,
      cardioLeft: this.showCardio() && !cardioLogged,
      coolDownLeft: this.isToday() && post !== null && !this.routineHasSteps(post, 'every'),
      cardioFirst: this.plan().kind === 'cardio',
    });
  });

  readonly nextLabel = computed(() => {
    const verb = this.isToday() ? 'Continue' : 'Log';
    switch (this.nextPart()) {
      case 'exercise': {
        const ex = this.nextExercise();
        const name = ex?.name.replace(/ \(.*\)$/, '').replace(/ machine$/i, '');
        return `${verb}: ${name}, set ${ex?.set}`;
      }
      case 'cardio':
        return `${verb}: ${this.plan().kind === 'gym' ? 'Walk' : 'Cardio'}`;
      case 'cool-down':
        return `${verb}: Cool-down`;
      default:
        return 'Start workout';
    }
  });

  readonly noteText = computed(() => this.day().note || '');

  private slotHasDoneSets(d: WorkoutDay, slot: MoveDef): boolean {
    const activeId = d.gym?.swaps?.[slot.id] || slot.id;
    return (d.gym?.sets?.[activeId] || []).some(s => s?.done);
  }

  private activeSlotMove(d: WorkoutDay, slot: MoveDef): MoveDef {
    const swappedId = d.gym?.swaps?.[slot.id];
    return (swappedId ? this.state.findMove(swappedId) : undefined) || slot;
  }

  readonly canSwapToHome = computed(() => {
    const d = this.day();
    const list = this.slots();
    const used = new Set<string>();
    for (const slot of list) {
      const active = this.activeSlotMove(d, slot);
      if (this.slotHasDoneSets(d, slot) || active.home) used.add(active.id);
    }
    return list.some(slot => {
      if (this.slotHasDoneSets(d, slot)) return false;
      const active = this.activeSlotMove(d, slot);
      if (active.home) return false;
      return Boolean(homeMoveFor(slot, used));
    });
  });

  readonly canRestoreGym = computed(() => {
    const d = this.day();
    return this.slots().some(slot => {
      if (this.slotHasDoneSets(d, slot)) return false;
      const swappedId = d.gym?.swaps?.[slot.id];
      if (!swappedId || swappedId === slot.id) return false;
      const active = this.state.findMove(swappedId);
      return Boolean(active?.home && !slot.home);
    });
  });

  constructor() {
    effect(() => {
      this.activeDate();
      this.openSlotId.set(null);
      this.modeOpen.set(false);
      this.addPanelOpen.set(false);
      this.warmUpOpened.set(false);
    });

    effect(() => {
      const avail = this.availableMoves();
      const ordered = [
        ...avail.filter(m => !m.slot && !m.optionalFamily && !m.custom),
        ...avail.filter(m => !m.slot && m.optionalFamily),
        ...avail.filter(m => Boolean(m.slot)),
        ...avail.filter(m => Boolean(m.custom)),
      ];
      const cur = this.selectedAddId();
      if (!ordered.some(m => m.id === cur)) {
        this.selectedAddId.set(ordered[0]?.id ?? '');
      }
    });
  }

  goToNextPart(): void {
    switch (this.nextPart()) {
      case 'warm-up':
        this.warmUpOpened.set(true);
        this.warmUpRef()?.reveal();
        break;
      case 'exercise':
        this.openSlotId.set(this.nextExercise()?.id ?? null);
        break;
      case 'cardio':
        this.cardioRef()?.reveal();
        break;
      case 'cool-down':
        this.coolDownRef()?.reveal();
        break;
    }
  }

  openExercise(slotId: string): void {
    this.openSlotId.set(slotId);
  }

  closeExercise(): void {
    this.openSlotId.set(null);
  }

  stepExercise(delta: -1 | 1): void {
    const list = this.slots();
    const nextIdx = this.openSlotIndex() + delta;
    if (nextIdx >= 0 && nextIdx < list.length) {
      this.openSlotId.set(list[nextIdx].id);
    }
  }

  async swapAllToHome(): Promise<void> {
    const d = this.day();
    const list = this.slots();
    const prevGym = d.gym ? structuredClone(d.gym) : undefined;
    const used = new Set<string>();
    for (const slot of list) {
      const active = this.activeSlotMove(d, slot);
      if (this.slotHasDoneSets(d, slot) || active.home) used.add(active.id);
    }

    const planSwaps: Array<{ slot: MoveDef; active: MoveDef; target: MoveDef }> = [];
    for (const slot of list) {
      if (this.slotHasDoneSets(d, slot)) continue;
      const active = this.activeSlotMove(d, slot);
      if (active.home) continue;
      const targetHome = homeMoveFor(slot, used);
      if (!targetHome || targetHome.id === active.id) continue;
      used.add(targetHome.id);
      planSwaps.push({ slot, active, target: targetHome });
    }

    if (!planSwaps.length) return;
    await this.state.mutateDay(d.date, copy => {
      const gym = this.state.ensureGym(copy);
      if (!gym.swaps) gym.swaps = {};
      for (const { slot, active, target } of planSwaps) {
        delete gym.sets?.[active.id];
        delete gym.counts?.[active.id];
        delete gym.effort?.[active.id];
        if (target.id === slot.id) delete gym.swaps[slot.id];
        else gym.swaps[slot.id] = target.id;
      }
      if (!Object.keys(gym.swaps).length) delete gym.swaps;
    });

    this.toast.show('Switched to home bodyweight swaps for today.', {
      label: 'Undo',
      run: () => {
        void this.state.mutateDay(d.date, copy => {
          if (prevGym) copy.gym = prevGym;
          else delete copy.gym;
        });
      },
    });
  }

  async restoreGymSwaps(): Promise<void> {
    const d = this.day();
    const list = this.slots();
    const prevGym = d.gym ? structuredClone(d.gym) : undefined;
    let restored = 0;

    await this.state.mutateDay(d.date, copy => {
      const gym = this.state.ensureGym(copy);
      if (!gym.swaps) return;
      for (const slot of list) {
        if (this.slotHasDoneSets(d, slot)) continue;
        const swappedId = gym.swaps[slot.id];
        if (!swappedId || swappedId === slot.id) continue;
        const active = this.state.findMove(swappedId);
        if (!active?.home || slot.home) continue;
        delete gym.sets?.[swappedId];
        delete gym.counts?.[swappedId];
        delete gym.effort?.[swappedId];
        delete gym.swaps[slot.id];
        restored += 1;
      }
      if (!Object.keys(gym.swaps).length) delete gym.swaps;
    });

    if (!restored) return;
    this.toast.show('Switched back to planned gym exercises.', {
      label: 'Undo',
      run: () => {
        void this.state.mutateDay(d.date, copy => {
          if (prevGym) copy.gym = prevGym;
          else delete copy.gym;
        });
      },
    });
  }

  formatShort(iso: string): string {
    return shortDate(iso);
  }

  formatLong(iso: string): string {
    return longDate(iso);
  }

  letterOf(iso: string): string {
    return dayLetter(iso);
  }

  async startPlan(): Promise<void> {
    const cleaned = cleanSettings({ startDate: this.setupDate() }).startDate;
    if (!cleaned) {
      this.toast.show('Choose a start date first.');
      return;
    }
    await this.state.updateSettings(prev => ({ ...prev, startDate: cleaned }));
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
  }

  shiftDate(delta: number): void {
    this.state.openDate(addDays(this.activeDate(), delta));
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
  }

  async selectMode(mode: DayMode): Promise<void> {
    const d = this.day();
    this.modeOpen.set(false);
    if (this.activeMode() === mode && !d.rest) return;
    const prevMode = d.mode;
    const prevRest = d.rest;
    const scheduled = scheduledModeFor(d.date);
    const nextMode = mode === scheduled ? undefined : mode;

    if (isGymMode(mode) && this.state.addingGymDate() === d.date) {
      this.state.addingGymDate.set(null);
    }
    if (mode === 'cardio' && this.state.addingCardioDate() === d.date) {
      this.state.addingCardioDate.set(null);
    }

    await this.state.mutateDay(d.date, copy => {
      delete copy.rest;
      if (nextMode) copy.mode = nextMode;
      else delete copy.mode;
    });

    const label = workoutModeById(mode).label;
    const dayPhrase = this.isToday() ? 'today' : 'this day';
    this.toast.show(`Switched to ${label} for ${dayPhrase}.`, {
      label: 'Undo',
      run: () => {
        void this.state.mutateDay(d.date, copy => {
          if (prevMode) copy.mode = prevMode;
          else delete copy.mode;
          if (prevRest) copy.rest = true;
          else delete copy.rest;
        });
      },
    });
  }

  addSelectedMove(): void {
    const id = this.selectedAddId();
    if (!id) return;
    this.addMoveToDay(id);
  }

  async createAndAdd(): Promise<void> {
    const title = this.newMoveName().trim();
    if (!title) {
      this.toast.show('Enter a name for the exercise.');
      this.newNameRef()?.nativeElement.focus();
      return;
    }
    if (this.state.allMoves().some(m => m.name.toLowerCase() === title.toLowerCase())) {
      this.toast.show('That exercise already exists. Choose it from the list.');
      return;
    }
    const id = `custom-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const scope = this.addScope();
    const split = this.activeGymSplit();
    const routine = this.state.activeRoutineIds();
    await this.state.updateSettings(prev => {
      const next = {
        ...prev,
        custom: [...(prev.custom || []), { id, name: title, kind: this.newMoveKind() }],
      };
      return scope === 'always' && !routine.includes(id)
        ? withSplitRoutine(next, split, [...routine, id])
        : next;
    });
    this.newMoveName.set('');
    await this.mutateMoveAddedToDay(id, scope, title);
  }

  private addMoveToDay(id: string): void {
    const scope = this.addScope();
    const split = this.activeGymSplit();
    const routine = this.state.activeRoutineIds();
    if (scope === 'always' && !routine.includes(id)) {
      void this.state.updateSettings(prev => withSplitRoutine(prev, split, [...routine, id]));
    }
    const move = this.state.findMove(id);
    void this.mutateMoveAddedToDay(id, scope, move?.name ?? 'Exercise');
  }

  private async mutateMoveAddedToDay(id: string, scope: 'always' | 'today', label: string): Promise<void> {
    const routine = this.state.activeRoutineIds();
    await this.state.mutateDay(this.activeDate(), copy => {
      const gym = this.state.ensureGym(copy);
      const unskip = () => {
        gym.skip = (gym.skip || []).filter(x => x !== id);
      };
      if (scope === 'always') unskip();
      else if (routine.includes(id)) unskip();
      else gym.extra = [...(gym.extra || []), id];
    });
    this.addPanelOpen.set(false);
    this.toast.show(`${label} added.`);
  }

  addExtra(kind: 'gym' | 'cardio'): void {
    const d = this.activeDate();
    if (kind === 'gym') this.state.addingGymDate.set(d);
    else this.state.addingCardioDate.set(d);
    if (this.day().rest) {
      void this.state.mutateDay(d, copy => {
        delete copy.rest;
      });
    }
  }

  hideExtra(kind: 'gym' | 'cardio'): void {
    if (kind === 'gym') this.state.addingGymDate.set(null);
    else this.state.addingCardioDate.set(null);
  }

  toggleRest(): void {
    const d = this.activeDate();
    const wasRest = Boolean(this.day().rest);
    this.state.addingGymDate.set(null);
    this.state.addingCardioDate.set(null);
    void this.state.mutateDay(d, copy => {
      if (wasRest) delete copy.rest;
      else copy.rest = true;
    });
  }

  onNoteInput(event: Event): void {
    const val = (event.target as HTMLTextAreaElement).value;
    void this.state.mutateDay(this.activeDate(), copy => {
      copy.note = val;
    });
  }
}
