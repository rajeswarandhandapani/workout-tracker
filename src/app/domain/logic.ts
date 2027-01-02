// Dates, totals and backup checks. No page access here, so all of it can be unit tested.

import {
  addDays,
  daysBetween,
  fromIso,
  localToday,
  mondayOf,
  nextMonday,
  toIso,
  weekDates,
  weekdayOf,
} from '../kit/dates';
import { makeCalendar as makeKitCalendar, reminderDue as kitReminderDue } from '../kit/ics';
import type {
  CardioEntry,
  CardioType,
  CustomKind,
  CustomMoveDef,
  DayGym,
  DayMode,
  DayStatus,
  EffortId,
  ExerciseHistoryPoint,
  GymSessionTiming,
  GymSplit,
  LastPerformance,
  MonthRow,
  MoveDef,
  NextSuggestion,
  QuarterId,
  ReminderSettings,
  RestAuditEntry,
  RestAuditStatus,
  SetEntry,
  SplitRoutines,
  WeekRow,
  WorkoutDay,
  WorkoutSettings,
} from './models';
import {
  CARDIO_GOAL,
  CARDIO_TYPES,
  CUSTOM_KINDS,
  DAY_MODES,
  EFFORTS,
  EXERCISE_REST_OPTIONS,
  MAX_SETS,
  REST_OPTIONS,
  SPLIT_EXERCISES,
  STEP_IDS,
  WEEKS,
  WEIGHT_STEPS,
  YEAR_WEEKS,
  type ScheduleSlot,
  cardioGoalForWeek,
  cardioName,
  is2027Plan,
  lookupMove,
  nextSunday,
  plannedSetsFor,
  sameFamily,
  scheduleForDate,
  sundayOf,
  workoutModeById,
} from './plan';

export { addDays, daysBetween, fromIso, localToday, mondayOf, nextMonday, nextSunday, sundayOf, toIso, weekDates, weekdayOf };

export const isDayMode = (val: unknown): val is DayMode =>
  typeof val === 'string' && (DAY_MODES as readonly string[]).includes(val);

export const isGymMode = (mode: DayMode | null | undefined): mode is GymSplit =>
  mode === 'full-body' || mode === 'upper-body' || mode === 'lower-body';

/** The default workout mode for a calendar date from the weekly schedule (null on rest days). */
export function scheduledModeFor(date: string): DayMode | null {
  const slot = scheduleForDate(date, weekdayOf(date));
  if (slot.defaultMode) return slot.defaultMode;
  if (slot.kind === 'gym') return 'full-body';
  if (slot.kind === 'cardio') return 'cardio';
  return null;
}

/** Active workout mode for a day, respecting rest days and per-day mode overrides. */
export function effectiveModeFor(date: string, day: Partial<WorkoutDay> | undefined): DayMode | null {
  if (day?.rest) return null;
  if (isDayMode(day?.mode)) return day.mode;
  return scheduledModeFor(date);
}

/** Which gym split applies when showing or editing exercises on this day. */
export function activeGymSplitFor(date: string, day: Partial<WorkoutDay> | undefined): GymSplit {
  if (isGymMode(day?.mode)) return day.mode;
  const scheduled = scheduledModeFor(date);
  if (isGymMode(scheduled)) return scheduled;
  return 'full-body';
}

/** Effective plan slot for a day, preserving weekly schedule copy unless overridden to another mode. */
export function effectivePlanFor(date: string, day: Partial<WorkoutDay> | undefined): ScheduleSlot {
  const base = scheduleForDate(date, weekdayOf(date));
  if (day?.rest || !isDayMode(day?.mode) || day.mode === scheduledModeFor(date)) return base;
  if (is2027Plan(date)) {
    // A moved session keeps its own walk or cardio minutes for that week, not the new day's.
    const mode = day.mode;
    const moved = [1, 2, 3, 4, 5, 6, 0].map(w => scheduleForDate(date, w)).find(s => s.defaultMode === mode);
    if (moved) return { ...moved, ...(base.optional ? { optional: true } : {}) };
  }
  const def = workoutModeById(day.mode);
  return {
    kind: def.kind,
    title: def.title,
    time: def.time,
    ...(base.optional ? { optional: true } : {}),
    ...(def.minutes != null ? { minutes: def.minutes } : base.minutes != null ? { minutes: base.minutes } : {}),
  };
}

/** Routine exercise IDs for a given gym split, falling back to that split's built-in preset. */
export function routineIdsForSplit(
  settings: Partial<WorkoutSettings> | undefined,
  split: GymSplit,
): string[] {
  if (split === 'full-body') {
    return settings?.routine === null || settings?.routine === undefined
      ? [...SPLIT_EXERCISES['full-body']]
      : [...settings.routine];
  }
  const saved = settings?.splitRoutines?.[split];
  return Array.isArray(saved) ? [...saved] : [...SPLIT_EXERCISES[split]];
}

/** Returns updated settings with a customized routine saved for the given gym split. */
export function withSplitRoutine(
  settings: WorkoutSettings,
  split: GymSplit,
  ids: string[],
): WorkoutSettings {
  if (split === 'full-body') {
    return { ...settings, routine: [...ids] };
  }
  return {
    ...settings,
    splitRoutines: {
      ...(settings.splitRoutines || {}),
      [split]: [...ids],
    },
  };
}

/** Week 1 is the Sunday-to-Saturday week holding the start date. Earlier dates give 0 or less. */
export const programWeek = (iso: string, start: string): number =>
  Math.floor(daysBetween(sundayOf(start), iso) / 7) + 1;

export const num = (text: string | number | null | undefined): number | null => {
  const n = Number.parseFloat(String(text ?? ''));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const doneIn = (list: Array<SetEntry | null | undefined> | undefined): SetEntry[] =>
  (list || []).filter((s): s is SetEntry => Boolean(s && s.done));

export const setsDone = (day: Partial<WorkoutDay> | undefined): number =>
  Object.values(day?.gym?.sets || {}).reduce((n, list) => n + doneIn(list).length, 0);

export const cardioOf = (day: Partial<WorkoutDay> | undefined): CardioEntry[] => day?.cardio || [];

export const moderateMinutes = (day: Partial<WorkoutDay> | undefined): number =>
  cardioOf(day)
    .filter(c => c.type !== 'gentle')
    .reduce((n, c) => n + c.minutes, 0);

/** The exercises for a day: the routine, this day's changes, and anything already logged that day. */
export function dayExerciseIds(day: Partial<WorkoutDay> | undefined, routine: string[]): string[] {
  const gym = day?.gym;
  const skip = gym?.skip || [];
  const ids = [...routine.filter(id => !skip.includes(id)), ...(gym?.extra || [])];
  const slotOfSwap = Object.fromEntries(
    Object.entries(gym?.swaps || {}).map(([slot, move]) => [move, slot]),
  );
  for (const [id, list] of Object.entries(gym?.sets || {})) {
    if (doneIn(list).length) ids.push(slotOfSwap[id] || id);
  }
  return [...new Set(ids)];
}

/** True when a day holds set rows, ticked or not. Unticked rows are weights and reps typed ahead of a set. */
export const hasSetRows = (day: Partial<WorkoutDay> | undefined): boolean =>
  Object.values(day?.gym?.sets || {}).some(list => list.length > 0);

/** True when a day has recorded session timing data (start, end, or rest entries). */
export const hasSessionData = (day: Partial<WorkoutDay> | undefined): boolean => {
  const s = day?.gym?.session;
  return Boolean(
    s && (s.startedAt != null || s.endedAt != null || s.warmUpDoneAt != null || s.coolDownDoneAt != null || (s.rests?.length ?? 0) > 0),
  );
};

export const isEmptyDay = (day: Partial<WorkoutDay> | undefined): boolean =>
  !day?.mode &&
  !setsDone(day) &&
  !hasSessionData(day) &&
  !Object.keys(day?.gym?.swaps || {}).length &&
  !Object.keys(day?.steps || {}).length &&
  !(day?.gym?.skip || []).length &&
  !(day?.gym?.extra || []).length &&
  !cardioOf(day).length &&
  !day?.rest &&
  !(day?.note || '').trim();

/** What a calendar cell shows: gym, cardio, both, rest, missed, future or open. */
export function statusOf(
  day: Partial<WorkoutDay> | undefined,
  iso: string,
  { today, start }: { today: string; start: string | null },
): DayStatus {
  const gym = setsDone(day) > 0;
  const cardio = cardioOf(day).length > 0;
  if (gym && cardio) return 'both';
  if (gym) return 'gym';
  if (cardio) return 'cardio';
  if (day?.rest) return 'rest';
  if (iso > today) return 'future';
  if (iso < today && start && iso >= start && !scheduleForDate(iso, weekdayOf(iso)).optional) return 'missed';
  return 'open';
}

export const weekCardioGoal = (weekStartIso: string): number =>
  cardioGoalForWeek(weekStartIso, addDays(weekStartIso, 6));

export function weekSummary(days: Record<string, WorkoutDay>, weekStart: string): { cardio: number; gym: number } {
  const dates = weekDates(weekStart);
  return {
    cardio: dates.reduce((n, d) => n + moderateMinutes(days[d]), 0),
    gym: dates.filter(d => setsDone(days[d]) > 0).length,
  };
}

export function programRows(days: Record<string, WorkoutDay>, start: string, count = WEEKS): WeekRow[] {
  const first = sundayOf(start);
  const latest = Object.keys(days)
    .filter(d => !isEmptyDay(days[d]))
    .sort()
    .pop();
  const total = Math.max(count, latest ? programWeek(latest, start) : 0);
  return Array.from({ length: total }, (_, i) => {
    const weekStart = addDays(first, i * 7);
    return { week: i + 1, weekStart, ...weekSummary(days, weekStart), goal: weekCardioGoal(weekStart) };
  });
}

/** Program weeks shown under 2026. Weeks from Dec 27 belong to the 2027 views, so none count twice. */
export function programRows2026(days: Record<string, WorkoutDay>, start: string): WeekRow[] {
  return programRows(days, start, WEEKS)
    .slice(0, WEEKS)
    .filter(r => r.weekStart < sundayOf('2027-01-01'));
}

export function programTotals(rows: WeekRow[]): { gym: number; cardio: number; goalWeeks: number } {
  return {
    gym: rows.reduce((n, r) => n + r.gym, 0),
    cardio: rows.reduce((n, r) => n + r.cardio, 0),
    goalWeeks: rows.filter(r => r.cardio >= (r.goal ?? CARDIO_GOAL)).length,
  };
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function yearQuarter(iso: string): QuarterId {
  const month = Number(iso.slice(5, 7));
  if (month <= 3) return 1;
  if (month <= 6) return 2;
  if (month <= 9) return 3;
  return 4;
}

export const yearWeekNumber = (iso: string): number =>
  Math.floor(daysBetween(sundayOf(`${iso.slice(0, 4)}-01-01`), iso) / 7) + 1;

export function quarterOfWeek(weekStartIso: string, year: number): QuarterId {
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  if (weekStartIso < yearStart) return 1;
  // Wednesday is the midpoint (4th day) of a Sunday-to-Saturday week.
  const mid = addDays(weekStartIso, 3);
  if (mid > yearEnd) return 4;
  return yearQuarter(mid);
}

export function yearRows(days: Record<string, WorkoutDay>, year: number): WeekRow[] {
  const yearEnd = `${year}-12-31`;
  const rows: WeekRow[] = [];
  let weekStart = sundayOf(`${year}-01-01`);
  let week = 1;
  while (weekStart <= yearEnd) {
    rows.push({
      week,
      weekStart,
      ...weekSummary(days, weekStart),
      goal: weekCardioGoal(weekStart),
    });
    weekStart = addDays(weekStart, 7);
    week += 1;
  }
  return rows;
}

export function quarterRows(days: Record<string, WorkoutDay>, year: number, quarter: QuarterId): WeekRow[] {
  return yearRows(days, year).filter(r => quarterOfWeek(r.weekStart, year) === quarter);
}

export function yearMonthRows(days: Record<string, WorkoutDay>, year: number): MonthRow[] {
  const rows: MonthRow[] = MONTH_LABELS.map((label, i) => ({
    month: `${year}-${String(i + 1).padStart(2, '0')}`,
    label,
    gym: 0,
    cardio: 0,
    activeDays: 0,
    sets: 0,
  }));
  const prefix = `${year}-`;
  for (const [date, day] of Object.entries(days)) {
    if (!date.startsWith(prefix)) continue;
    const idx = Number(date.slice(5, 7)) - 1;
    const row = rows[idx];
    if (!row) continue;
    const done = setsDone(day);
    const hasCardio = cardioOf(day).length > 0;
    if (done > 0) row.gym += 1;
    if (done > 0 || hasCardio) row.activeDays += 1;
    row.sets += done;
    row.cardio += moderateMinutes(day);
  }
  return rows;
}

/** The Progress tab that holds this date's week. Tabs use whole weeks, so Dec 27, 2026 is already in Q1. */
export function progressPeriodFor(iso: string): '2026' | 'Q1' | 'Q2' | 'Q3' | 'Q4' {
  const weekStart = sundayOf(iso);
  return weekStart < sundayOf('2027-01-01') ? '2026' : `Q${quarterOfWeek(weekStart, 2027)}`;
}

/** Days elapsed since the newest gym session before `beforeIso`, or null if none logged. */
export function daysSinceLastGym(days: Record<string, WorkoutDay>, beforeIso: string): number | null {
  const dates = Object.keys(days)
    .filter(d => d < beforeIso && setsDone(days[d]) > 0)
    .sort()
    .reverse();
  if (!dates.length) return null;
  return daysBetween(dates[0], beforeIso);
}

/** The most recent day before `before` with this exercise done. Used to pre-fill the next session. */
export function lastPerformance(
  days: Record<string, WorkoutDay>,
  id: string,
  before: string,
): LastPerformance | null {
  const dates = Object.keys(days)
    .filter(d => d < before)
    .sort()
    .reverse();
  for (const date of dates) {
    const sets = doneIn(days[date].gym?.sets?.[id]);
    if (sets.length) return { date, sets, effort: days[date].gym?.effort?.[id] };
  }
  return null;
}

/**
 * What to do next session, from the last session's sets and effort rating. Reps go up first and
 * weight second, and weight only rises once every set reached the top of the range.
 */
export function suggestNext(
  ex: MoveDef,
  last: { effort?: EffortId; sets?: SetEntry[] } | null | undefined,
  { week = 99, step = 5, date }: { week?: number; step?: number; date?: string } = {},
): NextSuggestion | null {
  if (!last?.effort || !last.sets?.length) return null;
  const { effort, sets } = last;
  const targetSets = plannedSetsFor(ex, date);
  const lowest = Math.min(...sets.map(s => s.value ?? 0));
  const atTop = sets.length >= targetSets && lowest >= ex.high;

  if (!ex.weighted) {
    const bump = ex.unit === 'sec' ? 5 : 1;
    const say = (action: NextSuggestion['action'], value: number, text?: string): NextSuggestion => ({
      action,
      weight: null,
      value,
      text: text || `Aim for ${value} ${ex.unit}.`,
    });
    if (effort === 'max') {
      return say('decrease', Math.max(ex.low, lowest - 2 * bump), `Aim for ${Math.max(ex.low, lowest - 2 * bump)} ${ex.unit} with solid form.`);
    }
    if (effort === 'hard') return say('hold', lowest, `Stay at ${lowest} ${ex.unit} until it feels steadier.`);
    if (lowest >= ex.high) {
      return say('hold', ex.high, 'You are at the top of the range. Slow the movement down to make it harder.');
    }
    return say('increase', Math.min(ex.high, lowest + (effort === 'easy' ? 2 : 1) * bump));
  }

  const weight = sets[sets.length - 1].weight;
  if (weight == null || weight <= 0) return null;
  const lighter = Math.max(step, Math.floor((weight * 0.9) / step) * step);
  const harder = Math.max(step, weight - step);
  const easier = Math.max(weight + step, Math.ceil((weight * 1.1) / step) * step);
  const hold = (value: number, text: string): NextSuggestion => ({ action: 'hold', weight, value, text });
  const drop = (text: string): NextSuggestion =>
    ex.assisted
      ? { action: 'decrease', weight: easier, value: ex.low, text }
      : lighter < weight
        ? { action: 'decrease', weight: lighter, value: ex.low, text }
        : hold(ex.low, `Stay at ${weight} lb and keep every rep controlled.`);
  const raise = (): NextSuggestion =>
    ex.assisted
      ? harder < weight
        ? { action: 'increase', weight: harder, value: ex.low, text: `Try ${harder} lb assistance for ${ex.low} reps if every rep feels controlled.` }
        : hold(ex.high, `Stay at ${weight} lb and keep every rep controlled.`)
      : { action: 'increase', weight: weight + step, value: ex.low, text: `Try ${weight + step} lb for ${ex.low} reps if every rep feels controlled.` };

  if (effort === 'max') {
    return drop(
      ex.assisted
        ? `Increase assistance to ${easier} lb and keep every rep controlled.`
        : `Drop to ${lighter} lb and keep every rep controlled.`,
    );
  }
  if (effort === 'hard') {
    return lowest < ex.low
      ? drop(
          ex.assisted
            ? `Increase assistance to ${easier} lb so you can reach ${ex.low} reps.`
            : `Drop to ${lighter} lb so you can reach ${ex.low} reps.`,
        )
      : hold(lowest, `Stay at ${weight} lb until it feels steadier.`);
  }
  if (atTop) {
    if (effort === 'good' && week < 3) {
      return hold(ex.high, `Weeks 1–2 are for technique, so stay at ${weight} lb.`);
    }
    return raise();
  }
  const value = effort === 'easy' ? ex.high : Math.min(ex.high, lowest + 1);
  return hold(value, `Stay at ${weight} lb and aim for ${value} reps.`);
}

/** How many set rows to show: today's choice, else at least the plan and what was done last time. */
export function setCountFor(day: Partial<WorkoutDay> | undefined, ex: MoveDef, last: LastPerformance | null): number {
  const chosen = day?.gym?.counts?.[ex.id];
  const saved = day?.gym?.sets?.[ex.id] || [];
  const lastTicked = saved.reduce((n, s, i) => (s?.done ? i + 1 : n), 0);
  const planned = plannedSetsFor(ex, day?.date);
  return Math.min(MAX_SETS, Math.max(chosen ?? Math.max(planned, last?.sets.length ?? 0), lastTicked));
}

/** True when every set reached the top of the range last time. Plank is timed, so it never asks. */
export const readyToIncrease = (
  last: { sets?: SetEntry[] } | null | undefined,
  ex: MoveDef,
  date?: string,
): boolean =>
  Boolean(
    ex.weighted &&
      last &&
      last.sets &&
      last.sets.length >= plannedSetsFor(ex, date) &&
      (last.sets[last.sets.length - 1].weight ?? 0) > (ex.assisted ? 5 : 0) &&
      last.sets.every(s => (s.value ?? 0) >= ex.high),
  );

export function lastCardio(days: Record<string, WorkoutDay>, before: string): CardioEntry | null {
  const dates = Object.keys(days)
    .filter(d => d < before)
    .sort()
    .reverse();
  for (const date of dates) {
    const entries = cardioOf(days[date]).filter(c => c.type !== 'gentle');
    if (entries.length) return entries[entries.length - 1];
  }
  return null;
}

/** One point per session: the heaviest weight, or longest hold for timed exercises. */
export function exerciseHistory(days: Record<string, WorkoutDay>, ex: MoveDef): ExerciseHistoryPoint[] {
  return Object.keys(days)
    .sort()
    .flatMap(date => {
      const sets = doneIn(days[date].gym?.sets?.[ex.id]);
      const values = sets
        .map(s => (ex.weighted ? s.weight : s.value))
        .filter((v): v is number => v != null);
      return values.length ? [{ date, value: Math.max(...values), sets }] : [];
    });
}

const APP = 'workout-tracker';
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const NOT_BACKUP = 'That file is not a Workout Tracker backup.';
const cleanNumber = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

export const DEFAULT_REMINDER: ReminderSettings = {
  enabled: false,
  time: '16:00',
  days: [1, 2, 3, 4, 5, 6],
};
const KIND_LABEL: Record<string, string> = { gym: 'Gym day', cardio: 'Cardio day', rest: 'Rest day' };

export function planDone(date: string, day: Partial<WorkoutDay> | undefined): boolean {
  const plan = effectivePlanFor(date, day);
  return Boolean(
    (plan.kind === 'gym' && setsDone(day) > 0) ||
      (plan.kind === 'cardio' && cardioOf(day).length > 0) ||
      (plan.kind === 'rest' && (day?.rest || cardioOf(day).length > 0 || setsDone(day) > 0)),
  );
}

export function reminderFor(
  date: string,
  day?: Partial<WorkoutDay>,
): { kind: string; title: string; body: string } {
  const plan = effectivePlanFor(date, day);
  const label = KIND_LABEL[plan.kind] || 'Workout';
  return {
    kind: plan.kind,
    title: `${label}: ${plan.title}`,
    body: `${plan.time} · Open Workout Tracker to log today's session.`,
  };
}

export function reminderDue({
  reminder,
  date,
  nowTime,
  day,
  lastSent,
}: {
  reminder: Partial<ReminderSettings> | null | undefined;
  date: string;
  nowTime: string;
  day: Partial<WorkoutDay> | undefined;
  lastSent: string | null | undefined;
}): boolean {
  if (day?.rest || planDone(date, day)) return false;
  return kitReminderDue({
    reminder: reminder
      ? {
          enabled: reminder.enabled,
          time: reminder.time,
          days: Array.isArray(reminder.days) ? reminder.days : DEFAULT_REMINDER.days,
        }
      : null,
    date,
    nowTime,
    isDone: false,
    lastSent: lastSent ?? null,
  });
}

export function makeCalendar({
  startDate,
  reminder = DEFAULT_REMINDER,
  today,
  weeks,
}: {
  startDate?: string | null;
  reminder?: Partial<ReminderSettings> | null;
  today: string;
  weeks?: number;
}): string {
  const base = ISO.test(startDate ?? '') ? (startDate as string) : today;
  const is2027 = is2027Plan(base);
  const anchor = is2027 ? base : sundayOf(base);
  const count = weeks ?? (is2027 ? YEAR_WEEKS : WEEKS);
  const time = TIME.test(reminder?.time ?? '') ? (reminder?.time as string) : DEFAULT_REMINDER.time;
  const days = Array.isArray(reminder?.days) ? reminder.days : DEFAULT_REMINDER.days;
  return makeKitCalendar({
    prodId: '-//Workout Tracker//EN',
    uidPrefix: 'workout-tracker',
    startDate: anchor,
    today,
    time,
    durationMin: is2027 ? 60 : 40,
    days,
    weeks: count,
    eventFor: iso => {
      const info = reminderFor(iso);
      const mode = scheduledModeFor(iso);
      if (!is2027Plan(iso) || !mode) return { title: info.title, body: info.body };
      // One event repeats all year while minutes step up, so leave the minutes to the app.
      return {
        title: info.title.replace(/ \+ \d+ min brisk walk$/, ' + brisk walk'),
        body: `Open Workout Tracker for this week's minutes and to log today's session.`,
      };
    },
  });
}

const cleanTimestamp = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : undefined;

const REST_AUDIT_STATUSES: ReadonlySet<string> = new Set(['completed', 'skipped', 'stopped']);

function cleanRestAudit(raw: unknown): RestAuditEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r['id'] === 'string' && r['id'].trim() ? r['id'].slice(0, 80) : '';
  const kind = r['kind'] === 'set' || r['kind'] === 'exercise' ? r['kind'] : null;
  const from = typeof r['from'] === 'string' && r['from'].trim() ? r['from'].slice(0, 80) : '';
  const startedAt = cleanTimestamp(r['startedAt']);
  const endedAt = cleanTimestamp(r['endedAt']);
  const actualSec = cleanNumber(r['actualSec']);
  const targetSec = cleanNumber(r['targetSec']);
  const status = typeof r['status'] === 'string' && REST_AUDIT_STATUSES.has(r['status'])
    ? (r['status'] as RestAuditStatus)
    : null;
  if (!id || !kind || !from || startedAt == null || endedAt == null || actualSec == null || targetSec == null || !status) {
    return null;
  }
  const entry: RestAuditEntry = {
    id,
    kind,
    from,
    startedAt,
    endedAt,
    actualSec: Math.round(actualSec),
    targetSec: Math.round(targetSec),
    status,
  };
  if (typeof r['setNumber'] === 'number' && Number.isInteger(r['setNumber']) && r['setNumber'] >= 1 && r['setNumber'] <= MAX_SETS) {
    entry.setNumber = r['setNumber'];
  }
  return entry;
}

function cleanSession(raw: unknown): GymSessionTiming | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const session: GymSessionTiming = {};
  const startedAt = cleanTimestamp(r['startedAt']);
  const endedAt = cleanTimestamp(r['endedAt']);
  const pausedAt = cleanTimestamp(r['pausedAt']);
  const pausedMs = cleanNumber(r['pausedMs']);
  const warmUpDoneAt = cleanTimestamp(r['warmUpDoneAt']);
  const coolDownDoneAt = cleanTimestamp(r['coolDownDoneAt']);
  if (startedAt != null) session.startedAt = startedAt;
  if (endedAt != null) session.endedAt = endedAt;
  if (pausedAt != null) session.pausedAt = pausedAt;
  if (pausedMs != null && pausedMs > 0) session.pausedMs = Math.round(pausedMs);
  if (warmUpDoneAt != null) session.warmUpDoneAt = warmUpDoneAt;
  if (coolDownDoneAt != null) session.coolDownDoneAt = coolDownDoneAt;
  if (Array.isArray(r['rests'])) {
    const rests = r['rests']
      .map(cleanRestAudit)
      .filter((x): x is RestAuditEntry => x !== null)
      .slice(-200);
    if (rests.length) session.rests = rests;
  }
  return Object.keys(session).length ? session : undefined;
}

function cleanSet(s: unknown): SetEntry {
  const raw = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
  const at = cleanTimestamp(raw['at']);
  return {
    weight: cleanNumber(raw['weight']),
    value: cleanNumber(raw['value']),
    done: raw['done'] === true,
    ...(at != null ? { at } : {}),
  };
}

function cleanDay(rawObj: Record<string, unknown>, known: (id: string) => unknown): WorkoutDay {
  const day: WorkoutDay = { date: String(rawObj['date']) };
  if (isDayMode(rawObj['mode'])) day.mode = rawObj['mode'];
  const rawGym = rawObj['gym'];
  if (rawGym && typeof rawGym === 'object' && !Array.isArray(rawGym)) {
    const g = rawGym as Record<string, unknown>;
    const sets: Record<string, SetEntry[]> = {};
    const rawSets = (g['sets'] && typeof g['sets'] === 'object' ? g['sets'] : {}) as Record<string, unknown>;
    for (const [id, list] of Object.entries(rawSets)) {
      if (known(id) && Array.isArray(list)) sets[id] = list.slice(0, MAX_SETS).map(cleanSet);
    }
    const gym: DayGym = { sets };
    const rawCounts = (g['counts'] && typeof g['counts'] === 'object' ? g['counts'] : {}) as Record<string, unknown>;
    const counts = Object.fromEntries(
      Object.entries(rawCounts).filter(
        ([id, n]) => known(id) && typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_SETS,
      ),
    ) as Record<string, number>;
    if (Object.keys(counts).length) gym.counts = counts;

    const ratings = EFFORTS.map(e => e.id as string);
    const rawEffort = (g['effort'] && typeof g['effort'] === 'object' ? g['effort'] : {}) as Record<string, unknown>;
    const effort = Object.fromEntries(
      Object.entries(rawEffort).filter(([id, val]) => known(id) && typeof val === 'string' && ratings.includes(val)),
    ) as Record<string, EffortId>;
    if (Object.keys(effort).length) gym.effort = effort;

    for (const key of ['skip', 'extra'] as const) {
      const rawArr = g[key];
      const ids = Array.isArray(rawArr) ? rawArr.filter((id): id is string => typeof id === 'string' && Boolean(known(id))) : [];
      if (ids.length) gym[key] = ids;
    }

    const rawSwaps = (g['swaps'] && typeof g['swaps'] === 'object' ? g['swaps'] : {}) as Record<string, unknown>;
    const swaps = Object.fromEntries(
      Object.entries(rawSwaps).filter(
        ([slot, move]) => typeof move === 'string' && sameFamily(slot, move),
      ),
    ) as Record<string, string>;
    if (Object.keys(swaps).length) gym.swaps = swaps;
    const session = cleanSession(g['session']);
    if (session) gym.session = session;
    day.gym = gym;
  }

  const rawSteps = rawObj['steps'];
  if (rawSteps && typeof rawSteps === 'object' && !Array.isArray(rawSteps)) {
    const stepMap = rawSteps as Record<string, unknown>;
    const ticked = STEP_IDS.filter(id => stepMap[id] === true);
    if (ticked.length) day.steps = Object.fromEntries(ticked.map(id => [id, true]));
  }

  if (Array.isArray(rawObj['cardio'])) {
    const types = CARDIO_TYPES.map(t => t[0] as string);
    const entries: CardioEntry[] = [];
    for (const c of rawObj['cardio']) {
      if (!c || typeof c !== 'object') continue;
      const cr = c as Record<string, unknown>;
      const ctype = cr['type'];
      const mins = cleanNumber(cr['minutes']);
      if (typeof ctype === 'string' && types.includes(ctype) && mins != null && mins > 0) {
        const at = cleanTimestamp(cr['at']);
        entries.push({
          id: String(cr['id'] ?? `${day.date}-${ctype}-${mins}`),
          type: ctype as CardioType,
          minutes: mins,
          hr: cleanNumber(cr['hr']),
          talk: cr['talk'] === true,
          ...(at != null ? { at } : {}),
        });
      }
    }
    if (entries.length) day.cardio = entries;
  }

  if (rawObj['rest'] === true) day.rest = true;
  if (typeof rawObj['note'] === 'string' && rawObj['note']) day.note = rawObj['note'].slice(0, 2000);
  return day;
}

function cleanCustom(list: unknown): CustomMoveDef[] {
  if (!Array.isArray(list)) return [];
  const kinds = CUSTOM_KINDS.map(k => k[0] as string);
  const out: CustomMoveDef[] = [];
  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    const mr = m as Record<string, unknown>;
    const id = typeof mr['id'] === 'string' ? mr['id'] : '';
    const name = typeof mr['name'] === 'string' ? mr['name'] : '';
    const kind = typeof mr['kind'] === 'string' ? mr['kind'] : '';
    if (/^custom-[\w-]+$/.test(id) && name.trim() && kinds.includes(kind)) {
      out.push({ id, name: name.trim().slice(0, 60), kind: kind as CustomKind });
      if (out.length >= 100) break;
    }
  }
  return out;
}

export function cleanSettings(raw: unknown): Partial<WorkoutSettings> {
  const out: Partial<WorkoutSettings> = {};
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  const custom = cleanCustom(r['custom']);
  if (custom.length) out.custom = custom;
  if (Array.isArray(r['routine'])) {
    out.routine = [...new Set(r['routine'])].filter(
      (id): id is string => typeof id === 'string' && Boolean(lookupMove(custom, id)),
    );
  }
  const rawSplits = r['splitRoutines'];
  if (rawSplits && typeof rawSplits === 'object' && !Array.isArray(rawSplits)) {
    const sr = rawSplits as Record<string, unknown>;
    const splitRoutines: SplitRoutines = {};
    for (const key of ['upper-body', 'lower-body'] as const) {
      if (Array.isArray(sr[key])) {
        splitRoutines[key] = [...new Set(sr[key])].filter(
          (id): id is string => typeof id === 'string' && Boolean(lookupMove(custom, id)),
        );
      }
    }
    if (Object.keys(splitRoutines).length) out.splitRoutines = splitRoutines;
  }
  const sd = typeof r['startDate'] === 'string' ? r['startDate'] : '';
  if (ISO.test(sd)) out.startDate = sd;
  if (typeof r['rest'] === 'number' && (REST_OPTIONS as readonly number[]).includes(r['rest'])) {
    out.rest = r['rest'];
  }
  if (
    typeof r['exerciseRest'] === 'number' &&
    (EXERCISE_REST_OPTIONS as readonly number[]).includes(r['exerciseRest'])
  ) {
    out.exerciseRest = r['exerciseRest'];
  }
  if (typeof r['step'] === 'number' && (WEIGHT_STEPS as readonly number[]).includes(r['step'])) {
    out.step = r['step'];
  }
  if (typeof r['beep'] === 'boolean') out.beep = r['beep'];
  const rem = r['reminder'];
  if (rem && typeof rem === 'object' && !Array.isArray(rem)) {
    const rm = rem as Record<string, unknown>;
    const days = Array.isArray(rm['days'])
      ? [...new Set(rm['days'].filter((d): d is number => typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6))]
      : [...DEFAULT_REMINDER.days];
    const tm = typeof rm['time'] === 'string' ? rm['time'] : '';
    out.reminder = {
      enabled: rm['enabled'] === true,
      time: TIME.test(tm) ? tm : DEFAULT_REMINDER.time,
      days,
    };
  }
  return out;
}

/** Seconds to rest after ticking a set (0 means do not start a rest timer). */
export function restSecondsFor(
  settings: Pick<WorkoutSettings, 'rest' | 'exerciseRest'>,
  exerciseComplete: boolean,
): number {
  if (exerciseComplete && settings.exerciseRest != null) {
    return settings.exerciseRest;
  }
  return settings.rest;
}

export interface SavedTimerAudit {
  id: string;
  date: string;
  kind: 'set' | 'exercise';
  from: string;
  setNumber?: number;
  startedAt: number;
  targetSec: number;
}

export interface SavedTimer {
  end: number;
  total: number;
  label: string;
  beep: boolean;
  audit?: SavedTimerAudit;
}

function cleanSavedTimerAudit(raw: unknown): SavedTimerAudit | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const id = typeof r['id'] === 'string' && r['id'].trim() ? r['id'] : '';
  const date = typeof r['date'] === 'string' && ISO.test(r['date']) ? r['date'] : '';
  const kind = r['kind'] === 'set' || r['kind'] === 'exercise' ? r['kind'] : null;
  const from = typeof r['from'] === 'string' && r['from'].trim() ? r['from'] : '';
  const startedAt = cleanTimestamp(r['startedAt']);
  const targetSec = cleanNumber(r['targetSec']);
  if (!id || !date || !kind || !from || startedAt == null || targetSec == null) return undefined;
  const out: SavedTimerAudit = { id, date, kind, from, startedAt, targetSec: Math.round(targetSec) };
  if (typeof r['setNumber'] === 'number' && Number.isInteger(r['setNumber']) && r['setNumber'] >= 1 && r['setNumber'] <= MAX_SETS) {
    out.setNumber = r['setNumber'];
  }
  return out;
}

/** Reads a timer saved before a reload. Returns null when it is damaged or already over. */
export function parseSavedTimer(text: string | null, now: number): SavedTimer | null {
  try {
    const t = JSON.parse(text || 'null') as Partial<SavedTimer> | null;
    if (!t || !Number.isFinite(t.end) || !Number.isFinite(t.total)) return null;
    const { end, total } = t as SavedTimer;
    // More time left than the timer ever had means the device clock moved.
    if (end <= now || end - now > total) return null;
    const audit = cleanSavedTimerAudit(t.audit);
    return {
      end,
      total,
      label: typeof t.label === 'string' ? t.label : 'Rest',
      beep: t.beep !== false,
      ...(audit ? { audit } : {}),
    };
  } catch {
    return null;
  }
}

export interface SessionRestStat {
  kind: 'set' | 'exercise';
  from: string;
  setNumber?: number;
  actualSec: number;
  targetSec?: number;
  status: RestAuditStatus | 'measured';
  at: number;
}

export interface SessionTimelineItem {
  at: number;
  kind: 'start' | 'warmup' | 'set' | 'rest' | 'cardio' | 'cooldown' | 'end';
  title: string;
  detail?: string;
  status?: RestAuditStatus | 'measured';
}

export interface SessionSummary {
  hasData: boolean;
  startedAt: number | null;
  endedAt: number | null;
  pausedAt: number | null;
  pausedMs: number;
  firstEventAt: number | null;
  lastEventAt: number | null;
  isActive: boolean;
  isPaused: boolean;
  isEnded: boolean;
  setRests: SessionRestStat[];
  exerciseRests: SessionRestStat[];
  avgSetRestSec: number | null;
  avgExerciseRestSec: number | null;
  skippedCount: number;
  timeline: SessionTimelineItem[];
}

const CLOCK_FMT = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

export function formatClockTime(ms: number): string {
  return CLOCK_FMT.format(new Date(ms));
}

export function formatDurationSec(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  return rem === 0 ? `${m}m` : `${m}m ${String(rem).padStart(2, '0')}s`;
}

export function formatElapsedClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatRestDelta(actualSec: number, targetSec: number): string {
  const diff = Math.round(actualSec - targetSec);
  if (diff === 0) return 'on target';
  return diff > 0 ? `+${diff}s` : `${diff}s`;
}

export function sessionElapsedMs(
  summary: Pick<SessionSummary, 'startedAt' | 'endedAt' | 'pausedAt' | 'pausedMs' | 'firstEventAt' | 'lastEventAt'>,
  nowMs: number,
  isLiveDay: boolean,
): number {
  const start = summary.startedAt ?? summary.firstEventAt;
  if (start == null) return 0;
  const end =
    summary.endedAt ??
    (summary.pausedAt != null ? summary.pausedAt : isLiveDay ? nowMs : (summary.lastEventAt ?? start));
  const raw = end - start - (summary.pausedMs || 0);
  return Math.max(0, raw);
}

function avgOf(values: number[]): number | null {
  if (!values.length) return null;
  return Math.round(values.reduce((sum, n) => sum + n, 0) / values.length);
}

/** Builds a chronological timeline and rest-gap summary for a workout day. */
export function buildSessionSummary(
  day: Partial<WorkoutDay> | undefined,
  nameOf: (moveId: string) => string = id => id,
): SessionSummary {
  const s = day?.gym?.session;
  const rests = [...(s?.rests || [])].sort((a, b) => a.startedAt - b.startedAt);
  const timeline: SessionTimelineItem[] = [];
  const timestamps: number[] = [];

  const doneSets: Array<{ moveId: string; name: string; setNumber: number; weight: number | null; value: number | null; at: number }> = [];
  for (const [moveId, list] of Object.entries(day?.gym?.sets || {})) {
    const name = nameOf(moveId);
    list.forEach((entry, idx) => {
      if (entry?.done && entry.at != null) {
        doneSets.push({ moveId, name, setNumber: idx + 1, weight: entry.weight, value: entry.value, at: entry.at });
      }
    });
  }
  doneSets.sort((a, b) => a.at - b.at);

  const cardioWithAt = cardioOf(day).filter((c): c is CardioEntry & { at: number } => c.at != null);
  cardioWithAt.sort((a, b) => a.at - b.at);

  if (s?.startedAt != null) {
    timestamps.push(s.startedAt);
    timeline.push({ at: s.startedAt, kind: 'start', title: 'Session started' });
  }
  if (s?.warmUpDoneAt != null) {
    timestamps.push(s.warmUpDoneAt);
    timeline.push({ at: s.warmUpDoneAt, kind: 'warmup', title: 'Warm-up finished' });
  }

  for (const ds of doneSets) {
    timestamps.push(ds.at);
    const detailParts: string[] = [];
    if (ds.weight != null) detailParts.push(`${ds.weight} lb`);
    if (ds.value != null) detailParts.push(`${ds.value}`);
    timeline.push({
      at: ds.at,
      kind: 'set',
      title: `${ds.name} · Set ${ds.setNumber}`,
      ...(detailParts.length ? { detail: detailParts.join(' × ') } : {}),
    });
  }

  for (const r of rests) {
    timestamps.push(r.startedAt, r.endedAt);
  }

  const setRests: SessionRestStat[] = [];
  const exerciseRests: SessionRestStat[] = [];

  for (const r of rests) {
    const stat: SessionRestStat = {
      kind: r.kind,
      from: r.from,
      ...(r.setNumber != null ? { setNumber: r.setNumber } : {}),
      actualSec: r.actualSec,
      targetSec: r.targetSec,
      status: r.status,
      at: r.endedAt,
    };
    if (r.kind === 'set') setRests.push(stat);
    else exerciseRests.push(stat);

    const statusNote = r.status === 'skipped' ? 'skipped' : r.status === 'stopped' ? 'stopped' : 'completed';
    const delta = formatRestDelta(r.actualSec, r.targetSec);
    timeline.push({
      at: r.startedAt,
      kind: 'rest',
      title: r.kind === 'exercise' ? 'Rest · Next exercise' : `Rest · ${r.from}`,
      detail: `${formatDurationSec(r.actualSec)} / target ${formatDurationSec(r.targetSec)} (${statusNote}, ${delta})`,
      status: r.status,
    });
  }

  // Fill in wall-clock gaps from consecutive set timestamps when no rest timer entry exists for that transition.
  for (let i = 1; i < doneSets.length; i++) {
    const prev = doneSets[i - 1];
    const curr = doneSets[i];
    const gapSec = Math.round((curr.at - prev.at) / 1000);
    if (gapSec <= 0) continue;
    const sameMove = prev.moveId === curr.moveId;
    const kind: 'set' | 'exercise' = sameMove ? 'set' : 'exercise';
    const hasAudit = rests.some(
      r => r.startedAt >= prev.at - 2000 && r.startedAt <= curr.at + 2000,
    );
    if (!hasAudit) {
      const stat: SessionRestStat = {
        kind,
        from: prev.name,
        setNumber: prev.setNumber,
        actualSec: gapSec,
        status: 'measured',
        at: curr.at,
      };
      if (kind === 'set') setRests.push(stat);
      else exerciseRests.push(stat);
      timeline.push({
        at: prev.at + 1,
        kind: 'rest',
        title: kind === 'exercise' ? 'Transition · Next exercise' : `Gap · ${prev.name}`,
        detail: `${formatDurationSec(gapSec)} elapsed`,
        status: 'measured',
      });
    }
  }

  for (const c of cardioWithAt) {
    timestamps.push(c.at);
    timeline.push({
      at: c.at,
      kind: 'cardio',
      title: cardioName(c.type),
      detail: `${c.minutes} min${c.hr ? ` · ${c.hr} bpm` : ''}`,
    });
  }
  if (s?.coolDownDoneAt != null) {
    timestamps.push(s.coolDownDoneAt);
    timeline.push({ at: s.coolDownDoneAt, kind: 'cooldown', title: 'Cool-down finished' });
  }
  if (s?.endedAt != null) {
    timestamps.push(s.endedAt);
    timeline.push({ at: s.endedAt, kind: 'end', title: 'Session finished' });
  }

  const orderRank: Record<SessionTimelineItem['kind'], number> = {
    start: 0,
    warmup: 1,
    set: 2,
    rest: 3,
    cardio: 4,
    cooldown: 5,
    end: 6,
  };
  timeline.sort((a, b) => (a.at !== b.at ? a.at - b.at : orderRank[a.kind] - orderRank[b.kind]));

  const firstEventAt = timestamps.length ? Math.min(...timestamps) : null;
  const lastEventAt = timestamps.length ? Math.max(...timestamps) : null;
  const startedAt = s?.startedAt ?? null;
  const endedAt = s?.endedAt ?? null;
  const pausedAt = s?.pausedAt ?? null;
  const pausedMs = s?.pausedMs ?? 0;

  return {
    hasData: Boolean(hasSessionData(day) || doneSets.length > 0 || cardioWithAt.length > 0),
    startedAt,
    endedAt,
    pausedAt,
    pausedMs,
    firstEventAt,
    lastEventAt,
    isActive: Boolean(startedAt != null && endedAt == null && pausedAt == null),
    isPaused: Boolean(startedAt != null && endedAt == null && pausedAt != null),
    isEnded: endedAt != null,
    setRests,
    exerciseRests,
    avgSetRestSec: avgOf(setRests.map(r => r.actualSec)),
    avgExerciseRestSec: avgOf(exerciseRests.map(r => r.actualSec)),
    skippedCount: rests.filter(r => r.status === 'skipped').length,
    timeline,
  };
}

export function formatSessionSummaryText(
  summary: SessionSummary,
  dateIso: string,
  elapsedMs: number,
): string {
  const lines: string[] = [`Session timing (${dateIso})`];
  if (elapsedMs > 0) lines.push(`Duration: ${formatDurationSec(Math.round(elapsedMs / 1000))}`);
  if (summary.avgSetRestSec != null) lines.push(`Avg set rest: ${formatDurationSec(summary.avgSetRestSec)}`);
  if (summary.avgExerciseRestSec != null) {
    lines.push(`Avg transition: ${formatDurationSec(summary.avgExerciseRestSec)}`);
  }
  if (summary.skippedCount > 0) lines.push(`Skipped timers: ${summary.skippedCount}`);
  if (summary.timeline.length) {
    lines.push('');
    for (const item of summary.timeline) {
      lines.push(
        `${formatClockTime(item.at)} — ${item.title}${item.detail ? ` (${item.detail})` : ''}`,
      );
    }
  }
  return lines.join('\n');
}

export const makeBackup = (
  days: WorkoutDay[],
  settings: Partial<WorkoutSettings>,
  exportedAt: string,
): string => JSON.stringify({ app: APP, version: 1, exportedAt, settings, days }, null, 1);

/** Reads a backup file, keeping only known fields. Throws a readable message if it can't be used. */
export function parseBackup(text: string): { settings: Partial<WorkoutSettings>; days: WorkoutDay[] } {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error(NOT_BACKUP);
  }
  if (!file || typeof file !== 'object') throw new Error(NOT_BACKUP);
  const f = file as Record<string, unknown>;
  if (f['app'] !== APP || !Array.isArray(f['days'])) throw new Error(NOT_BACKUP);
  const settings = cleanSettings(f['settings']);
  const known = (id: string) => lookupMove(settings.custom, id);
  const days = f['days']
    .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object' && ISO.test(String((d as Record<string, unknown>)['date'] ?? ''))))
    .map(d => cleanDay(d, known))
    .filter(d => !isEmptyDay(d));
  return { settings, days };
}
