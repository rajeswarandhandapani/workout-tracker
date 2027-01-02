// The 12-week plan, as data. Screens and totals read from here, so changes are made once.
// Only the training plan lives here: no names, measurements or lab results.

import { addDays, weekdayOf } from '../kit/dates';

/** Sunday starting the Sunday–Saturday week that holds `iso`. */
export const sundayOf = (iso: string): string => addDays(iso, -weekdayOf(iso));

/** `iso` if it is a Sunday, otherwise the upcoming Sunday. */
export const nextSunday = (iso: string): string =>
  weekdayOf(iso) === 0 ? iso : addDays(sundayOf(iso), 7);
import type {
  CardioType,
  CustomKind,
  CustomMoveDef,
  DayMode,
  EffortId,
  FamilyDef,
  GymSplit,
  MoveDef,
  RoutineDef,
  YearBlockDef,
} from './models';

export const WEEKS = 12;
export const YEAR_WEEKS = 52;
export const CARDIO_GOAL = 150;
export const GYM_PER_WEEK = 3;
export const HEART_RATE = '91–127 bpm';
export const PLAN_2027_START = '2026-12-23';
export const PLAN_2027_END = '2027-12-31';

export interface ScheduleSlot {
  kind: 'gym' | 'cardio' | 'rest';
  defaultMode?: DayMode;
  title: string;
  time: string;
  optional?: boolean;
  minutes?: number;
}

export interface WorkoutModeDef {
  id: DayMode;
  label: string;
  shortLabel: string;
  kind: 'cardio' | 'gym';
  title: string;
  time: string;
  subtitle: string;
  minutes?: number;
  exercises?: readonly string[];
}

export const GYM_SPLITS: readonly GymSplit[] = ['full-body', 'upper-body', 'lower-body'];
export const DAY_MODES: readonly DayMode[] = ['cardio', 'full-body', 'upper-body', 'lower-body'];

export const SPLIT_EXERCISES: Record<GymSplit, readonly string[]> = {
  'full-body': ['chest-press', 'leg-press', 'lat-pulldown', 'leg-curl', 'seated-row', 'plank'],
  'upper-body': ['chest-press', 'lat-pulldown', 'seated-row', 'shoulder-press', 'plank'],
  'lower-body': ['leg-press', 'leg-curl', 'back-extension', 'leg-press-calf', 'plank'],
};

export const WORKOUT_MODES: readonly WorkoutModeDef[] = [
  {
    id: 'cardio',
    label: 'Cardio',
    shortLabel: 'Cardio',
    kind: 'cardio',
    title: 'Brisk walk or cycling',
    time: '20–30 min',
    subtitle: 'Moderate heart rate · talk test',
    minutes: 20,
  },
  {
    id: 'full-body',
    label: 'Full body',
    shortLabel: 'Full',
    kind: 'gym',
    title: 'Full-body machine workout',
    time: '50–55 min',
    subtitle: 'Push, pull, legs and core',
    exercises: SPLIT_EXERCISES['full-body'],
  },
  {
    id: 'upper-body',
    label: 'Upper body',
    shortLabel: 'Upper',
    kind: 'gym',
    title: 'Upper-body workout',
    time: '40–45 min',
    subtitle: 'Chest, back, shoulders and core',
    exercises: SPLIT_EXERCISES['upper-body'],
  },
  {
    id: 'lower-body',
    label: 'Lower body',
    shortLabel: 'Lower',
    kind: 'gym',
    title: 'Lower-body workout',
    time: '40–45 min',
    subtitle: 'Legs, glutes, calves and core',
    exercises: SPLIT_EXERCISES['lower-body'],
  },
];

export const workoutModeById = (id: DayMode): WorkoutModeDef =>
  WORKOUT_MODES.find(m => m.id === id) ?? WORKOUT_MODES[1];

const GYM: ScheduleSlot = { kind: 'gym', title: 'Full-body machine workout', time: '30–40 min' };
const CARDIO: ScheduleSlot = { kind: 'cardio', title: 'Brisk walk or cycling', time: '20–25 min to start', minutes: 20 };

// Indexed by Date.getDay(): 0 is Sunday. Optional days never show as missed.
export const SCHEDULE: ScheduleSlot[] = [
  { kind: 'rest', title: 'Rest or gentle walk', time: 'Optional', optional: true, minutes: 20 },
  GYM,
  CARDIO,
  GYM,
  CARDIO,
  GYM,
  { kind: 'cardio', title: 'Brisk walk, cycle or swim', time: '30 min, if convenient', minutes: 30, optional: true },
];

export interface CardioRampStep {
  label: string;
  goal: number;
  /** Brisk walk after each of the three gym sessions. */
  gymWalk: number;
  /** Each of the two cardio days (Tue and Sun). */
  cardioDay: number;
}

// Session minutes for each weekly goal, so the week's plan adds up to its goal.
export const CARDIO_RAMP_2027: readonly CardioRampStep[] = [
  { label: 'Through January', goal: 100, gymWalk: 10, cardioDay: 35 },
  { label: 'February', goal: 125, gymWalk: 15, cardioDay: 40 },
  { label: 'March onward', goal: 150, gymWalk: 20, cardioDay: 45 },
  { label: 'Holiday weeks', goal: 75, gymWalk: 10, cardioDay: 25 },
];

// 2027 weekly schedule (effective Dec 23, 2026): Mon Upper, Tue Cardio, Wed Flex, Thu Lower,
// Fri Flex, Sat Full, Sun Cardio (≥48h between gym days). Minutes follow the week's cardio goal.
export function schedule2027For(goal: number): ScheduleSlot[] {
  const step = CARDIO_RAMP_2027.find(s => s.goal === goal) ?? CARDIO_RAMP_2027[2];
  const gym = (id: GymSplit, name: string): ScheduleSlot => ({
    kind: 'gym',
    defaultMode: id,
    title: `${name} + ${step.gymWalk} min brisk walk`,
    time: `${workoutModeById(id).time} + ${step.gymWalk} min walk`,
    minutes: step.gymWalk,
  });
  const cardio = (title: string): ScheduleSlot => ({
    kind: 'cardio',
    defaultMode: 'cardio',
    title,
    time: `${step.cardioDay}–${step.cardioDay + 5} min`,
    minutes: step.cardioDay,
  });
  return [
    cardio('Brisk walk, cycle or swim'),
    gym('upper-body', 'Upper-body workout'),
    cardio('Brisk walk or cycling'),
    { kind: 'rest', title: 'Flex / optional easy walk', time: 'Optional', optional: true, minutes: 20 },
    gym('lower-body', 'Lower-body workout'),
    { kind: 'rest', title: 'Flex / optional walk', time: 'Optional', optional: true, minutes: 20 },
    gym('full-body', 'Full-body workout'),
  ];
}

export const SCHEDULE_2027: ScheduleSlot[] = schedule2027For(CARDIO_GOAL);

export const CONSISTENCY_TARGET = 0.85;
export const HOLIDAY_CARDIO_GOAL = 75;
export const HOLIDAY_WEEKS_2027: ReadonlySet<string> = new Set([
  '2027-11-21', // Thanksgiving week
  '2027-12-19', // Christmas week
  '2027-12-26', // Year-end / New Year week
]);

export const consistencyGoal = (full: number, rate = CONSISTENCY_TARGET): number =>
  Math.max(1, Math.round(full * rate));

export const BLOCKS_2027: readonly YearBlockDef[] = [
  {
    quarter: 1,
    label: 'Q1',
    title: 'Build & balance',
    start: '2027-01-01',
    end: '2027-03-31',
    cardioRange: '100 → 150 min/wk',
    focus: 'Mon/Thu/Sat Upper/Lower/Full (3 sets on core lifts); add Shoulder Press, Back Extension & Calves; ramp cardio 100 → 125 → 150 min/wk.',
  },
  {
    quarter: 2,
    label: 'Q2',
    title: 'Sustain 150+ & variety',
    start: '2027-04-01',
    end: '2027-06-30',
    cardioRange: '150 min/wk',
    focus: 'Hold 150+ moderate min/wk; mix cycling or swimming once a week; steady +5 lb progression.',
  },
  {
    quarter: 3,
    label: 'Q3',
    title: 'Strength & endurance',
    start: '2027-07-01',
    end: '2027-09-30',
    cardioRange: '150 min/wk',
    focus: 'Consolidate core lift gains; rotate Side plank or Dead bug for core variety; track HR efficiency.',
  },
  {
    quarter: 4,
    label: 'Q4',
    title: 'Peak & holiday floor',
    start: '2027-10-01',
    end: '2027-12-31',
    cardioRange: '150 min/wk (75 min holidays)',
    focus: 'Finish strong; Thanksgiving (Nov 21) and Christmas/New Year (Dec 19, Dec 26) automatically step down to a 75 min holiday floor.',
  },
];

export const is2027Plan = (iso: string): boolean => iso >= PLAN_2027_START;

export function scheduleForDate(iso: string, weekday: number): ScheduleSlot {
  if (!is2027Plan(iso)) return SCHEDULE[weekday];
  const weekStart = sundayOf(iso);
  return schedule2027For(cardioGoalForWeek(weekStart, addDays(weekStart, 6)))[weekday];
}

export function cardioGoalForWeek(weekStartIso: string, weekEndIso: string): number {
  if (weekEndIso < PLAN_2027_START) return CARDIO_GOAL;
  if (HOLIDAY_WEEKS_2027.has(weekStartIso)) return HOLIDAY_CARDIO_GOAL;
  if (weekEndIso <= '2027-01-31') return 100;
  if (weekEndIso <= '2027-02-28') return 125;
  return CARDIO_GOAL;
}

export const blockOfDate = (iso: string): YearBlockDef | undefined =>
  BLOCKS_2027.find(b => iso >= b.start && iso <= b.end);

export const PROGRESSION_NOTES: readonly string[] = [
  'Main lifts target 3 working sets in 2027 to maintain weekly volume; new accessories (Shoulder press, Back extension, Calf raise) start at 2 sets.',
  'Double progression: build reps first (10 → 11 → 12), then raise weight by your smallest jump (+5 lb) once every set reaches the top cleanly.',
  'Always tap an Effort rating (Easy, Good, Hard, Form slipped) after finishing an exercise so the app calculates your next session automatically.',
  'Assisted pull-up works in reverse: progress by reducing assistance weight by 5 lb once all sets reach 12 controlled reps.',
  'Plank builds seconds first (up to 40–60 sec per set). Once solid, rotate in Side plank or Dead bug for core variety.',
];

export const MISSED_DAY_NOTES: readonly string[] = [
  'Mon/Thu/Sat gym spacing leaves at least 48 hours between every lift, with Wed and Fri as built-in Flex / makeup days.',
  'Missed Monday’s upper body? Do it on Wednesday and keep the rest of the week as planned.',
  'Missed Thursday’s lower body? Do it on Friday, then swap the weekend: cardio on Saturday, full body on Sunday.',
  'Missed Saturday’s full body? Do it on Sunday and do Sunday’s cardio on Saturday if you can, or skip it.',
  'After a Sunday full body, swap Monday and Tuesday: cardio on Monday, upper body on Tuesday. Never double up two workouts in one day.',
  'Aim for ~85% consistency across the year (about 135 gym visits and 45 weeks on cardio target), not 100% perfection.',
  'Skipped 1 gym day (3–5 days off): change nothing and resume right at your last logged weight and reps.',
  'Skipped 7–10 days: keep the same weight and aim for 10 clean reps. Skipped 14+ days: ease in 10–15% lighter for 1–2 sessions.',
  'Thanksgiving (Nov 21) and Christmas/New Year (Dec 19, Dec 26) automatically use a 75 min holiday cardio floor so travel weeks still count as on target.',
];

export const SCHEDULE_ORDER = [0, 1, 2, 3, 4, 5, 6] as const;

export const EXERCISES: FamilyDef[] = [
  {
    id: 'chest-press',
    name: 'Chest press machine',
    family: 'Horizontal push',
    focus: 'Chest, shoulders, triceps',
    sets: 2,
    low: 10,
    high: 12,
    unit: 'reps',
    weighted: true,
    alternates: [
      { id: 'db-bench', name: 'Dumbbell bench press', how: 'Lie on a flat bench. Enter the weight of one dumbbell.' },
      { id: 'smith-bench', name: 'Smith machine bench press', how: 'Set the safety catches at chest height and press the bar smoothly.' },
      { id: 'cable-press', name: 'Cable chest press', how: 'At a cable crossover or functional trainer, stand in a split stance and press forward at chest height.' },
      { id: 'db-floor-press', name: 'Dumbbell floor press', how: 'Lie on the floor with knees bent. Enter the weight of one dumbbell.' },
      { id: 'push-up', name: 'Push-up', how: 'Hands under your shoulders on the floor (on toes or knees), keep your body in a straight line, lower your chest, and press back up.', weighted: false, home: true },
      { id: 'incline-pushup', name: 'Incline push-up', how: 'Hands on a sturdy bench, counter, or bar, with your body in a straight line.', weighted: false, home: true },
    ],
  },
  {
    id: 'leg-press',
    name: 'Leg press machine',
    family: 'Squat family',
    focus: 'Legs and glutes',
    sets: 2,
    low: 10,
    high: 12,
    unit: 'reps',
    weighted: true,
    alternates: [
      { id: 'hack-squat', name: 'Hack squat machine', how: 'Start lighter than your leg press weight.' },
      { id: 'smith-squat', name: 'Smith machine squat', how: 'Set the safety stops first. Place feet slightly forward and sit back with control.' },
      { id: 'goblet-squat', name: 'Goblet squat', how: 'Hold one dumbbell at your chest and squat to a comfortable depth.' },
      { id: 'step-up', name: 'Dumbbell step-up', how: 'Step onto a low bench or box. Enter one dumbbell, and reps per leg.' },
      { id: 'split-squat', name: 'Dumbbell split squat', how: 'Stand in a split stance and lower your back knee toward the floor. Enter one dumbbell, and reps per leg.' },
      { id: 'leg-extension', name: 'Leg extension machine', how: 'Adjust the backrest so your knees align with the pivot, and straighten your legs with control.', fallback: 'Quads only (no glutes)' },
      { id: 'bodyweight-squat', name: 'Bodyweight squat', how: 'Feet shoulder-width apart, sit your hips back and down as if into a chair with your chest up, then stand tall.', weighted: false, home: true },
      { id: 'reverse-lunge', name: 'Bodyweight reverse lunge', how: 'Step one foot back, lower your back knee toward the floor with control, and drive back up. Enter reps per leg.', weighted: false, home: true },
    ],
  },
  {
    id: 'lat-pulldown',
    name: 'Lat pulldown machine',
    family: 'Vertical pull',
    focus: 'Back',
    sets: 2,
    low: 10,
    high: 12,
    unit: 'reps',
    weighted: true,
    alternates: [
      { id: 'assisted-pullup', name: 'Assisted pull-up machine', how: 'Often labeled Assisted Chin/Dip. Kneel or stand on the pad and pull your chin to the bar. Log the assistance weight (less weight is harder).', assisted: true },
      { id: 'single-arm-pulldown', name: 'Single-arm cable pulldown', how: 'At a high cable pulley, pull your elbow down to your side. Enter reps per arm.' },
      { id: 'kneeling-pulldown', name: 'Half-kneeling cable pulldown', how: 'Kneel on one knee in front of a high cable pulley and pull the handle to your ribs. Enter reps per arm.' },
      { id: 'band-pulldown', name: 'Band pulldown', how: 'Anchor a band overhead or in a doorway and pull your elbows down to your sides.', weighted: false },
      { id: 'straight-arm-pulldown', name: 'Straight-arm cable pulldown', how: 'At a high cable pulley, keep your arms nearly straight and bring the bar to your thighs.', fallback: 'Lats only (no biceps)' },
      { id: 'floor-lat-pulldown', name: 'Floor lat pulldown', how: 'Lie face down on a mat, reach your arms overhead, lift your chest slightly, and pull your elbows down toward your ribs while squeezing your lats.', weighted: false, home: true },
    ],
  },
  {
    id: 'leg-curl',
    name: 'Seated leg curl machine',
    family: 'Knee flexion',
    focus: 'Hamstrings',
    sets: 2,
    low: 12,
    high: 12,
    unit: 'reps',
    weighted: true,
    alternates: [
      { id: 'lying-curl', name: 'Lying leg curl machine', how: 'Often labeled Prone Leg Curl. Curl slowly and keep your hips on the pad.' },
      { id: 'standing-curl', name: 'Standing leg curl machine', how: 'Curl one heel toward your glute on a standing leg curl machine or low cable. Enter reps per leg.' },
      { id: 'ball-curl', name: 'Stability ball leg curl', how: 'Lie on your back with heels on a ball, lift your hips, and roll the ball in.', weighted: false },
      { id: 'romanian-deadlift', name: 'Dumbbell Romanian deadlift', how: 'Soft knees, push your hips back and keep your back flat. Start light.', fallback: 'Hip-hinge fallback' },
      { id: 'slider-leg-curl', name: 'Towel slider leg curl', how: 'Lie on your back with heels on a towel or socks on a smooth floor, lift your hips, slide heels out, and curl them back in.', weighted: false, home: true },
      { id: 'hamstring-walkout', name: 'Hamstring bridge walkout', how: 'Lie on your back in a glute bridge, take small heel steps out until legs are nearly straight, then walk back in. Works on any rug or mat.', weighted: false, home: true },
    ],
  },
  {
    id: 'seated-row',
    name: 'Seated row machine',
    family: 'Horizontal pull',
    focus: 'Back',
    sets: 2,
    low: 10,
    high: 12,
    unit: 'reps',
    weighted: true,
    alternates: [
      { id: 'chest-supported-row', name: 'Chest-supported row machine', how: 'Often labeled Diverging Row or Iso-Lateral Row. Keep your chest on the pad and squeeze your shoulder blades.' },
      { id: 'cable-row', name: 'Seated cable row', how: 'Often labeled Low Row. Use the low cable pulley with a close-grip handle.' },
      { id: 'incline-db-row', name: 'Chest-supported dumbbell row', how: 'Lie chest-down on an incline bench and row both dumbbells. Enter one dumbbell.' },
      { id: 'db-row', name: 'Single-arm dumbbell row', how: 'One hand and knee on a bench. Enter one dumbbell, and reps per arm.' },
      { id: 'prone-floor-row', name: 'Prone floor row', how: 'Lie face down on a mat with your chest lifted slightly, pull your elbows back to your sides, and squeeze your shoulder blades together.', weighted: false, home: true },
      { id: 'towel-door-row', name: 'Towel doorway row', how: 'Loop a sturdy towel around a solid doorknob or post, lean back with straight arms, and pull your chest toward your hands.', weighted: false, home: true },
      { id: 'inverted-row', name: 'Inverted body row', how: 'Hang under a low bar or sturdy table set at waist or chest height and pull your chest up toward it.', weighted: false, home: true },
    ],
  },
  {
    id: 'plank',
    name: 'Plank',
    family: 'Core stability',
    focus: 'Core',
    sets: 2,
    low: 20,
    high: 40,
    unit: 'sec',
    weighted: false,
    home: true,
    alternates: [
      { id: 'incline-plank', name: 'Incline forearm plank', how: 'Forearms or hands on a bench, chair, or counter with your body in a straight line.', unit: 'sec', low: 20, high: 40, weighted: false, home: true },
      { id: 'side-plank', name: 'Side plank', how: 'Balance on one forearm and the side of your foot or knee. Log seconds per side.', unit: 'sec', low: 15, high: 30, weighted: false, home: true },
      { id: 'dead-bug', name: 'Dead bug', how: 'Lie on your back, press your lower back flat, and slowly lower opposite arm and leg. Reps per side.', unit: 'reps', low: 8, high: 10, weighted: false, home: true },
      { id: 'bird-dog', name: 'Bird dog', how: 'On hands and knees, extend opposite arm and leg while keeping your hips level. Reps per side.', unit: 'reps', low: 8, high: 10, weighted: false, home: true },
      { id: 'pallof-press', name: 'Cable or band Pallof press', how: 'Stand sideways to a cable or band at chest height, press straight out, and resist twisting. Reps per side.', unit: 'reps', low: 10, high: 12, weighted: false },
    ],
  },
];

export const EXTRA_FAMILIES: FamilyDef[] = [
  {
    id: 'shoulder-press',
    name: 'Shoulder press machine',
    family: 'Vertical push',
    focus: 'Shoulders and triceps',
    sets: 2,
    low: 10,
    high: 12,
    unit: 'reps',
    weighted: true,
    optionalFamily: true,
    how: 'Often labeled Overhead Press. Press upward in a controlled arc without arching your lower back.',
    alternates: [
      { id: 'seated-db-press', name: 'Seated dumbbell shoulder press', how: 'Sit with back support and press dumbbells overhead. Enter one dumbbell.' },
      { id: 'landmine-press', name: 'Single-arm landmine press', how: 'Press the angled bar upward and forward from shoulder height. Reps per arm.', fallback: 'Angled press (shoulder-friendly)' },
      { id: 'cable-shoulder-press', name: 'Single-arm cable shoulder press', how: 'At a low cable pulley, stand staggered and press a handle overhead from shoulder height. Reps per arm.' },
      { id: 'pike-pushup', name: 'Pike push-up', how: 'Start in an inverted-V position with hips high, lower the top of your head toward the floor between your hands, and press back up.', weighted: false, home: true },
    ],
  },
  {
    id: 'back-extension',
    name: 'Back extension (45° bench)',
    family: 'Hip hinge',
    focus: 'Glutes and lower back',
    sets: 2,
    low: 10,
    high: 12,
    unit: 'reps',
    weighted: false,
    optionalFamily: true,
    how: 'Often labeled 45° Hyperextension or Roman Chair. Hinge at the hips and rise until your body forms a straight line.',
    alternates: [
      { id: 'cable-pull-through', name: 'Cable pull-through', how: 'At a low cable pulley, face away, hinge your hips back, and stand tall.', weighted: true },
      { id: 'hip-thrust-machine', name: 'Hip thrust machine', how: 'Often labeled Glute Drive. Drive through your heels to lift your hips to a flat tabletop position.', weighted: true, fallback: 'Glutes focus (minimal lower back)' },
      { id: 'kb-deadlift', name: 'Dumbbell or kettlebell deadlift', how: 'Stand over the weight, push your hips back, and stand tall with a flat back.', weighted: true },
      { id: 'floor-back-extension', name: 'Floor back extension', how: 'Lie face down on a mat with hands by your temples or sides, gently lift your chest by squeezing your glutes and lower back, then lower slowly.', weighted: false, home: true },
      { id: 'glute-bridge', name: 'Glute bridge', how: 'Lie on your back and lift your hips by driving through your heels.', weighted: false, home: true, fallback: 'Glutes focus (minimal lower back)' },
    ],
  },
  {
    id: 'leg-press-calf',
    name: 'Leg press calf raise',
    family: 'Calf raise',
    focus: 'Calves',
    sets: 2,
    low: 12,
    high: 15,
    unit: 'reps',
    weighted: true,
    optionalFamily: true,
    how: 'Use a Calf Extension machine or place the balls of your feet at the bottom of the Leg Press sled. Keep knees nearly straight and press through your toes.',
    alternates: [
      { id: 'standing-calf-raise', name: 'Standing calf raise machine', how: 'Use a Standing Calf Raise machine, or hold a dumbbell in one hand on a step with a post for balance.' },
      { id: 'calf-raise', name: 'Seated calf raise machine', how: 'Sit with the pad over your lower thighs, lower your heels for a gentle stretch, and press up onto the balls of your feet.', fallback: 'Soleus focus (less upper calf)' },
      { id: 'bodyweight-calf-raise', name: 'Bodyweight calf raise', how: 'Stand on the floor or the edge of a stair holding a wall or rail for balance, rise onto the balls of your feet, and lower slowly.', weighted: false, home: true },
    ],
  },
];

export const ALL_FAMILIES: FamilyDef[] = [...EXERCISES, ...EXTRA_FAMILIES];

export const MOVES: MoveDef[] = ALL_FAMILIES.flatMap((ex): MoveDef[] => {
  const { alternates, ...base } = ex;
  return [
    base,
    ...(alternates || []).map((a): MoveDef => ({
      ...base,
      optionalFamily: undefined,
      home: undefined,
      weighted: true,
      slot: ex.id,
      ...a,
    })),
  ];
});

export const moveById = (id: string): MoveDef | undefined => MOVES.find(m => m.id === id);

export const familyRootId = (moveOrId: MoveDef | string | null | undefined): string | null => {
  const m = typeof moveOrId === 'string' ? moveById(moveOrId) : moveOrId;
  return m ? (m.slot || m.id) : null;
};

export const familyMembers = (moveOrId: MoveDef | string | null | undefined): MoveDef[] => {
  const rootId = familyRootId(moveOrId);
  return rootId ? MOVES.filter(m => (m.slot || m.id) === rootId) : [];
};

export const alternatesOf = (ex: MoveDef | string): MoveDef[] => {
  const id = typeof ex === 'string' ? ex : ex.id;
  return familyMembers(ex).filter(m => m.id !== id);
};

export const sameFamily = (a: MoveDef | string | null | undefined, b: MoveDef | string | null | undefined): boolean => {
  const aId = typeof a === 'string' ? a : a?.id;
  const bId = typeof b === 'string' ? b : b?.id;
  const fa = familyRootId(a);
  const fb = familyRootId(b);
  return Boolean(fa && fa === fb && aId !== bId);
};

/** Best zero-equipment home bodyweight exercise in the same family (or the move itself if already home). */
export function homeMoveFor(
  moveOrId: MoveDef | string | null | undefined,
  excludeIds?: ReadonlySet<string>,
): MoveDef | undefined {
  const m = typeof moveOrId === 'string' ? moveById(moveOrId) : moveOrId;
  if (!m) return undefined;
  if (m.home && !excludeIds?.has(m.id)) return m;
  const candidates = familyMembers(m).filter(c => c.home && !excludeIds?.has(c.id));
  return candidates.find(c => !c.fallback) || candidates[0];
}

export const CUSTOM_KINDS: ReadonlyArray<[CustomKind, string]> = [
  ['weight', 'Weight and reps'],
  ['reps', 'Reps only'],
  ['time', 'Timed (seconds)'],
];

export const customMove = ({ id, name, kind }: CustomMoveDef): MoveDef => ({
  id,
  name,
  kind,
  custom: true,
  focus: 'Your exercise',
  sets: 2,
  low: kind === 'time' ? 20 : 10,
  high: kind === 'time' ? 40 : 12,
  unit: kind === 'time' ? 'sec' : 'reps',
  weighted: kind === 'weight',
});

export function lookupMove(custom: CustomMoveDef[] | null | undefined, id: string): MoveDef | undefined {
  const made = (custom || []).find(m => m.id === id);
  return moveById(id) || (made ? customMove(made) : undefined);
}

export const EFFORTS: ReadonlyArray<{ id: EffortId; label: string; reps: string; time: string }> = [
  { id: 'easy', label: 'Easy', reps: '4 or more reps left', time: 'Could go much longer' },
  { id: 'good', label: 'Good', reps: '2–3 good reps left', time: 'Could go a bit longer' },
  { id: 'hard', label: 'Hard', reps: '0–1 reps left', time: 'Only just made it' },
  { id: 'max', label: 'Form slipped', reps: 'Reps stopped being controlled', time: 'Form stopped being solid' },
];

export const WEIGHT_STEPS = [2.5, 5, 10, 15] as const;
export const REST_OPTIONS = [60, 75, 90, 120, 150, 180] as const;
export const EXERCISE_REST_OPTIONS = [0, 60, 90, 120, 180] as const;

export const TOTAL_SETS = EXERCISES.reduce((n, e) => n + e.sets, 0);
export const MAX_SETS = 6;
export const CORE_FAMILY_IDS: ReadonlySet<string> = new Set(EXERCISES.map(e => e.id));

/** Planned working sets for an exercise on `iso`: core lifts use 3 sets starting Dec 23, 2026. */
export function plannedSetsFor(
  ex: Pick<MoveDef, 'id' | 'slot' | 'sets'>,
  iso?: string | null,
): number {
  if (!iso || !is2027Plan(iso)) return ex.sets;
  const root = ex.slot || ex.id;
  return CORE_FAMILY_IDS.has(root) ? 3 : ex.sets;
}

export const target = (ex: Pick<MoveDef, 'sets' | 'low' | 'high' | 'unit'>): string =>
  `${ex.sets} × ${ex.low === ex.high ? ex.low : `${ex.low}–${ex.high}`}${ex.unit === 'sec' ? ' sec' : ''}`;

export interface MediaTarget {
  video?: string;
  name?: string;
  text?: string;
}

export const videoUrl = (item: string | MediaTarget | null | undefined): string => {
  const name = typeof item === 'string' ? item : item?.video || item?.name || item?.text || '';
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} exercise proper form how to`)}`;
};

export const gifUrl = (item: string | MediaTarget | null | undefined): string => {
  const name = typeof item === 'string' ? item : item?.video || item?.name || item?.text || '';
  return `https://www.google.com/search?tbm=isch&tbs=itp:animated&q=${encodeURIComponent(`${name} exercise form gif`)}`;
};

export const CARDIO_TYPES: ReadonlyArray<[CardioType, string]> = [
  ['walk', 'Brisk walk'],
  ['cycle', 'Cycling'],
  ['swim', 'Swim'],
  ['run', 'Run'],
  ['gentle', 'Gentle walk'],
];

export const cardioName = (type: string): string =>
  (CARDIO_TYPES.find(t => t[0] === type) || [type, type])[1];

export const PHASES = [
  { from: 1, to: 2, name: 'Learn technique and build consistency' },
  { from: 3, to: 6, name: 'Gradually extend cardio toward the weekly target' },
  { from: 7, to: 12, name: 'Maintain the routine and progress weights slowly' },
] as const;

export const phaseOf = (week: number) => PHASES.find(p => week >= p.from && week <= p.to);

export const GYM_NOTES = [
  'Start with a 5-minute easy warm-up and finish with a brief cool-down.',
  'Lift with control: rest 60–90 seconds on isolation and core moves, 90–120+ seconds on heavier compound lifts, and 1–3 minutes between exercises (longer when the next move works similar muscles).',
  'Use light weights that allow good form and leave about 2–3 good reps in reserve.',
  'Increase weight gradually, and only when all reps feel controlled.',
  'Ask gym staff to show the correct machine setup.',
];

export const CARDIO_NOTES = [
  `Build gradually toward at least ${CARDIO_GOAL} minutes of moderate cardio per week. Add short walks when convenient.`,
  'Brisk walking is enough. Running is optional.',
  'Talk test: breathing faster, but still able to speak in full sentences.',
  `A rough moderate-intensity heart rate range is ${HEART_RATE}, though individual values vary.`,
  'If you take medicines that affect heart rate or have a heart condition, ask a clinician for individual guidance.',
];

export const FOOD_NOTES = [
  'Eat fish about twice a week, around 4 oz cooked per serving. Salmon, sardines, trout, Atlantic mackerel and golden pomfret all fit.',
  'Prefer baked, grilled, steamed or lightly pan-fried fish with a little olive or canola oil. Limit deep-frying and frequent butter or ghee-heavy meals.',
  'Increase soluble fiber from oats, beans, lentils, chickpeas, fruit and vegetables, and choose whole grains more often.',
  'Replace saturated fats with unsaturated fats such as nuts, seeds and olive or canola oil. Limit processed meats, pastries and frequent fried foods.',
  'Maintain a healthy weight rather than aiming for weight loss. Protein powder is optional, and food-first protein is fine.',
];

export type RoutineKey =
  | 'gym-pre'
  | 'gym-post'
  | 'upper-pre'
  | 'upper-post'
  | 'lower-pre'
  | 'lower-post'
  | 'cardio-pre'
  | 'cardio-post';

export const ROUTINES: Record<RoutineKey, RoutineDef> = {
  'gym-pre': {
    title: 'Warm-up',
    time: 'About 7 min',
    steps: [
      { id: 'gp-watch', text: 'Start Apple Watch workout', detail: 'Choose Traditional Strength Training', watch: true },
      { id: 'gp-cardio', text: 'Easy treadmill walk or bike', detail: '5 minutes at a gentle pace', seconds: 300 },
      { id: 'gp-legs', text: 'Leg swings', detail: '10 each leg, holding on for balance' },
      { id: 'gp-hips', text: 'Hip circles', detail: '10 each direction' },
      { id: 'gp-arms', text: 'Arm circles', detail: '10 forward, 10 back' },
      { id: 'gp-squat', text: 'Bodyweight squats', detail: '10 slow reps' },
    ],
  },
  'gym-post': {
    title: 'Cool-down and stretch',
    time: 'About 7 min',
    steps: [
      { id: 'gs-walk', text: 'Easy walk', detail: '2 minutes', seconds: 120 },
      { id: 'gs-quad', text: 'Standing quad stretch', detail: '30 sec each leg', seconds: 30 },
      { id: 'gs-ham', text: 'Seated hamstring stretch', detail: '30 sec each leg', seconds: 30 },
      { id: 'gs-chest', text: 'Doorway chest stretch', detail: '30 sec', seconds: 30 },
      { id: 'gs-lat', text: 'Overhead side reach', detail: '30 sec each side', seconds: 30 },
      { id: 'gs-glute', text: 'Figure-four glute stretch', detail: '30 sec each side', seconds: 30 },
      { id: 'gs-watch', text: 'End Apple Watch workout', detail: 'Press End on the Watch so it saves', watch: true },
    ],
  },
  'upper-pre': {
    title: 'Upper-body warm-up',
    time: 'About 5 min',
    steps: [
      { id: 'up-watch', text: 'Start Apple Watch workout', detail: 'Choose Traditional Strength Training', watch: true },
      { id: 'up-cardio', text: 'Easy bike or brisk walk', detail: '3–5 minutes to warm your upper body', seconds: 180 },
      { id: 'up-arms', text: 'Arm circles', detail: '10 forward, 10 back' },
      { id: 'up-rolls', text: 'Shoulder rolls', detail: '10 backward, 10 forward' },
      { id: 'up-pull', text: 'Band or air pull-aparts', detail: '12 slow reps squeezing shoulder blades' },
    ],
  },
  'upper-post': {
    title: 'Upper-body cool-down',
    time: 'About 5 min',
    steps: [
      { id: 'us-walk', text: 'Easy slow-down walk', detail: '2 minutes (tap + on Watch for your brisk walk first)', seconds: 120 },
      { id: 'us-chest', text: 'Doorway chest stretch', detail: '30 sec', seconds: 30 },
      { id: 'us-lat', text: 'Overhead side reach', detail: '30 sec each side', seconds: 30 },
      { id: 'us-shoulder', text: 'Cross-body shoulder stretch', detail: '30 sec each arm', seconds: 30 },
      { id: 'us-calf', text: 'Calf stretch (after walk)', detail: '30 sec each leg', seconds: 30 },
      { id: 'us-watch', text: 'End Apple Watch workout', detail: 'Press End on the Watch so strength and walk both save', watch: true },
    ],
  },
  'lower-pre': {
    title: 'Lower-body warm-up',
    time: 'About 6 min',
    steps: [
      { id: 'lp-watch', text: 'Start Apple Watch workout', detail: 'Choose Traditional Strength Training', watch: true },
      { id: 'lp-cardio', text: 'Easy treadmill walk or bike', detail: '5 minutes at a gentle pace', seconds: 300 },
      { id: 'lp-ankle', text: 'Ankle circles', detail: '10 each foot' },
      { id: 'lp-legs', text: 'Leg swings', detail: '10 each leg, holding on for balance' },
      { id: 'lp-hips', text: 'Hip circles', detail: '10 each direction' },
      { id: 'lp-squat', text: 'Bodyweight squats', detail: '10 slow reps' },
    ],
  },
  'lower-post': {
    title: 'Lower-body cool-down',
    time: 'About 6 min',
    steps: [
      { id: 'ls-walk', text: 'Easy slow-down walk', detail: '2 minutes (tap + on Watch for your brisk walk first)', seconds: 120 },
      { id: 'ls-calf', text: 'Calf stretch', detail: '30 sec each leg', seconds: 30 },
      { id: 'ls-quad', text: 'Standing quad stretch', detail: '30 sec each leg', seconds: 30 },
      { id: 'ls-ham', text: 'Seated hamstring stretch', detail: '30 sec each leg', seconds: 30 },
      { id: 'ls-hip', text: 'Hip flexor stretch', detail: '30 sec each side', seconds: 30 },
      { id: 'ls-glute', text: 'Figure-four glute stretch', detail: '30 sec each side', seconds: 30 },
      { id: 'ls-watch', text: 'End Apple Watch workout', detail: 'Press End on the Watch so strength and walk both save', watch: true },
    ],
  },
  'cardio-pre': {
    title: 'Warm-up',
    time: 'About 4 min',
    steps: [
      { id: 'cp-watch', text: 'Start Apple Watch workout', detail: 'Choose Outdoor Walk, Indoor Walk, Outdoor Cycle, Indoor Cycle or Pool Swim', watch: true },
      { id: 'cp-ankle', text: 'Ankle circles', detail: '10 each foot' },
      { id: 'cp-legs', text: 'Leg swings', detail: '10 each leg, holding on for balance' },
      { id: 'cp-easy', text: 'Start at an easy pace', detail: '3 minutes before picking up to brisk', seconds: 180 },
    ],
  },
  'cardio-post': {
    title: 'Cool-down and stretch',
    time: 'About 6 min',
    steps: [
      { id: 'cs-slow', text: 'Slow down', detail: '3 minutes at an easy pace', seconds: 180 },
      { id: 'cs-calf', text: 'Calf stretch', detail: '30 sec each leg', seconds: 30 },
      { id: 'cs-quad', text: 'Standing quad stretch', detail: '30 sec each leg', seconds: 30 },
      { id: 'cs-ham', text: 'Standing hamstring stretch', detail: '30 sec each leg', seconds: 30 },
      { id: 'cs-hip', text: 'Hip flexor stretch', detail: '30 sec each side', seconds: 30 },
      { id: 'cs-watch', text: 'End Apple Watch workout', detail: 'Its summary shows the average heart rate to log here', watch: true },
    ],
  },
};

export const STEP_IDS = Object.values(ROUTINES).flatMap(r => r.steps.map(s => s.id));

export const FOLLOW_UP =
  'Discuss lipid results and overall cardiovascular risk with a healthcare professional. Consider repeating the lipid panel after about 8–12 weeks if the clinician agrees.';
export const SAFETY =
  'Stop exercising and seek urgent medical help for chest pain, fainting, or severe or unusual shortness of breath.';
export const CHECK_FIRST =
  'With known heart disease, uncontrolled blood pressure, major exercise limitations, or advice to restrict exercise or protein, check with a clinician before starting. This is general wellness guidance, not individual medical care.';
