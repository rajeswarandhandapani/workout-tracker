import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_REMINDER, activeGymSplitFor, addDays, buildSessionSummary, cleanSettings, daysSinceLastGym, effectiveModeFor, effectivePlanFor, exerciseHistory, formatDurationSec, formatElapsedClock, formatRestDelta, formatSessionSummaryText, hasSessionData, isEmptyDay, lastCardio, lastPerformance, makeBackup, makeCalendar, moderateMinutes, nextSunday, parseBackup, planDone, programRows, programTotals, programWeek, quarterOfWeek, quarterRows, readyToIncrease, reminderDue, reminderFor, restSecondsFor, routineIdsForSplit, scheduledModeFor, sessionElapsedMs, setCountFor, setsDone, statusOf, sundayOf, weekCardioGoal, weekSummary, withSplitRoutine, dayExerciseIds, suggestNext, yearMonthRows, yearQuarter, yearRows, yearWeekNumber, programRows2026, weekDates, weekdayOf, hasSetRows, parseSavedTimer, progressPeriodFor } from '../src/app/domain/logic.ts';
import { ALL_FAMILIES, BLOCKS_2027, CARDIO_RAMP_2027, CONSISTENCY_TARGET, DAY_MODES, EXERCISE_REST_OPTIONS, EXTRA_FAMILIES, GYM_SPLITS, HOLIDAY_CARDIO_GOAL, HOLIDAY_WEEKS_2027, MISSED_DAY_NOTES, PLAN_2027_START, PROGRESSION_NOTES, REST_OPTIONS, SCHEDULE_2027, SPLIT_EXERCISES, WORKOUT_MODES, YEAR_WEEKS, blockOfDate, cardioGoalForWeek, consistencyGoal, is2027Plan, lookupMove, customMove, MAX_SETS, EXERCISES, MOVES, ROUTINES, STEP_IDS, TOTAL_SETS, alternatesOf, familyMembers, gifUrl, homeMoveFor, moveById, plannedSetsFor, sameFamily, scheduleForDate, target, videoUrl } from '../src/app/domain/plan.ts';
import { hasAnimation, hasArt, momentOf, panelSpecs } from '../src/app/domain/art.ts';
import {
  SETTINGS_CHUNK_ID,
  buildWorkoutChunks,
  dayChunkId,
  emptyWorkoutSyncLedger,
  mergeWorkoutChunks,
  normalizeWorkoutSettings,
} from '../src/app/domain/sync-merge.ts';

const LEG = EXERCISES.find(e => e.id === 'leg-press');
const PLANK = EXERCISES.find(e => e.id === 'plank');
const set = (weight, value, done = true) => ({ weight, value, done });
const gym = (id, sets) => ({ sets: { [id]: sets } });

test('the plan has twelve sets of six exercises', () => {
  assert.equal(EXERCISES.length, 6);
  assert.deepEqual(
    EXERCISES.map(e => e.id),
    ['chest-press', 'leg-press', 'lat-pulldown', 'leg-curl', 'seated-row', 'plank'],
  );
  assert.equal(TOTAL_SETS, 12);
  assert.equal(target(LEG), '2 × 10–12');
  assert.equal(target(EXERCISES.find(e => e.id === 'leg-curl')), '2 × 12');
  assert.equal(target(PLANK), '2 × 20–40 sec');
});

test('alternates keep the family and valid targets of the exercise they replace', () => {
  assert.equal(new Set(MOVES.map(m => m.id)).size, MOVES.length, 'ids are unique');
  assert.equal(EXTRA_FAMILIES.length, 3);
  for (const ex of ALL_FAMILIES) {
    assert.ok(ex.family, `${ex.name} has a family`);
    assert.ok(alternatesOf(ex).length >= 2, `${ex.name} has alternates`);
    for (const alt of alternatesOf(ex)) {
      if (ex.id === 'plank') {
        assert.ok(['sec', 'reps'].includes(alt.unit));
        assert.equal(alt.sets, ex.sets);
        assert.ok(alt.low > 0 && alt.high >= alt.low);
        assert.equal(alt.weighted, false);
      } else {
        assert.equal(target(alt), target(ex));
      }
      assert.equal(alt.focus, ex.focus);
      assert.equal(alt.family, ex.family);
      assert.ok(alt.how, `${alt.name} says how to do it`);
    }
  }
  assert.equal(moveById('goblet-squat').weighted, true);
  assert.equal(moveById('push-up').weighted, false);
  assert.equal(moveById('incline-pushup').weighted, false);
  assert.equal(moveById('dead-bug').unit, 'reps');
  assert.equal(moveById('assisted-pullup').assisted, true);
  assert.ok(alternatesOf(PLANK).length >= 5, 'plank has core stability alternates');
});

test('every exercise family has a zero-equipment home bodyweight swap', () => {
  for (const fam of ALL_FAMILIES) {
    const homeOptions = familyMembers(fam).filter(m => m.home);
    assert.ok(homeOptions.length >= 1, `${fam.name} (${fam.family}) has at least one home swap`);
    for (const opt of homeOptions) {
      assert.equal(opt.weighted, false, `${opt.name} needs no weight entry`);
    }
    const best = homeMoveFor(fam);
    assert.ok(best?.home, `${fam.name} resolves a home move`);
    assert.equal(best.fallback, undefined, `${fam.name} resolves a non-fallback home move`);
  }
  assert.deepEqual(
    EXERCISES.map(e => homeMoveFor(e)?.id),
    ['push-up', 'bodyweight-squat', 'floor-lat-pulldown', 'slider-leg-curl', 'prone-floor-row', 'plank'],
  );
  assert.deepEqual(
    EXTRA_FAMILIES.map(e => homeMoveFor(e)?.id),
    ['pike-pushup', 'floor-back-extension', 'bodyweight-calf-raise'],
  );
  assert.equal(moveById('pallof-press').home, undefined, 'cable/band move does not inherit home from plank');
  assert.equal(homeMoveFor('chest-press', new Set(['push-up']))?.id, 'incline-pushup');
  assert.equal(homeMoveFor('leg-press', new Set(['bodyweight-squat']))?.id, 'reverse-lunge');
});

test('sameFamily allows swapping between any two exercises in a family', () => {
  assert.equal(sameFamily('chest-press', 'push-up'), true);
  assert.equal(sameFamily('leg-press', 'goblet-squat'), true);
  assert.equal(sameFamily('leg-press', 'bodyweight-squat'), true);
  assert.equal(sameFamily('leg-press', 'leg-extension'), true);
  assert.equal(sameFamily('lat-pulldown', 'floor-lat-pulldown'), true);
  assert.equal(sameFamily('leg-curl', 'slider-leg-curl'), true);
  assert.equal(sameFamily('seated-row', 'prone-floor-row'), true);
  assert.equal(sameFamily('shoulder-press', 'pike-pushup'), true);
  assert.equal(sameFamily('back-extension', 'floor-back-extension'), true);
  assert.equal(sameFamily('back-extension', 'glute-bridge'), true);
  assert.equal(sameFamily('leg-press-calf', 'bodyweight-calf-raise'), true);
  assert.equal(sameFamily('leg-press-calf', 'calf-raise'), true);
  assert.equal(sameFamily('goblet-squat', 'smith-squat'), true);
  assert.equal(sameFamily('leg-press', 'leg-press'), false);
  assert.equal(sameFamily('leg-press', 'db-row'), false);
  const file = JSON.stringify({
    app: 'workout-tracker',
    days: [{ date: '2026-11-09', gym: { swaps: { 'goblet-squat': 'smith-squat', 'chest-press': 'push-up', 'leg-press': 'db-row' } } }],
  });
  assert.deepEqual(parseBackup(file).days[0].gym.swaps, { 'goblet-squat': 'smith-squat', 'chest-press': 'push-up' });
});

test('assisted pull-up reduces assistance weight to progress and adds assistance to ease off', () => {
  const ASSISTED = moveById('assisted-pullup');
  const up = suggestNext(ASSISTED, { effort: 'good', sets: [set(60, 12), set(60, 12)] }, { week: 5, step: 5 });
  assert.deepEqual([up.action, up.weight, up.value], ['increase', 55, 10]);
  const down = suggestNext(ASSISTED, { effort: 'max', sets: [set(60, 12), set(60, 12)] }, { week: 5, step: 5 });
  assert.deepEqual([down.action, down.weight, down.value], ['decrease', 70, 10]);
  assert.equal(readyToIncrease({ sets: [set(60, 12), set(60, 12)] }, ASSISTED), true);
  assert.equal(readyToIncrease({ sets: [set(5, 12), set(5, 12)] }, ASSISTED), false);
});

test('external video and animated GIF helper URLs encode exercise names cleanly', () => {
  assert.match(videoUrl(LEG), /^https:\/\/www\.youtube\.com\/results\?search_query=Leg%20press%20/);
  assert.match(gifUrl(LEG), /^https:\/\/www\.google\.com\/search\?tbm=isch&tbs=itp:animated&q=Leg%20press%20/);
  assert.match(videoUrl('Cable crunch'), /Cable%20crunch/);
});

test('every routine starts or ends the Watch once, and step ids are unique', () => {
  assert.equal(new Set(STEP_IDS).size, STEP_IDS.length);
  for (const routine of Object.values(ROUTINES)) assert.equal(routine.steps.filter(s => s.watch).length, 1);
  assert.match(ROUTINES['gym-pre'].steps[0].text, /Start Apple Watch/);
  assert.match(ROUTINES['gym-post'].steps.at(-1).text, /End Apple Watch/);
});

test('an alternate keeps its own history, apart from the machine', () => {
  const days = { '2026-11-09': { gym: { swaps: { 'leg-press': 'goblet-squat' }, sets: { 'goblet-squat': [set(25, 12), set(25, 12)] } } } };
  assert.equal(lastPerformance(days, 'leg-press', '2026-11-11'), null);
  assert.equal(lastPerformance(days, 'goblet-squat', '2026-11-11').sets[0].weight, 25);
  assert.equal(setsDone(days['2026-11-09']), 2);
  assert.deepEqual(exerciseHistory(days, moveById('goblet-squat')).map(p => p.value), [25]);
});

test('set rows follow the plan, last session and today', () => {
  const three = { sets: [set(60, 12), set(60, 12), set(60, 10)] };
  assert.equal(setCountFor({}, LEG, null), 2, 'the plan by default');
  assert.equal(setCountFor({}, LEG, { sets: [set(60, 12)] }), 2, 'never below the plan on its own');
  assert.equal(setCountFor({}, LEG, three), 3, 'carries an extra set forward');
  assert.equal(setCountFor({ gym: { counts: { 'leg-press': 2 } } }, LEG, three), 2, 'today wins');
  assert.equal(setCountFor({ gym: { counts: { 'leg-press': 4 } } }, LEG, null), 4);
  assert.equal(setCountFor({ gym: { counts: { 'leg-press': 2 }, sets: { 'leg-press': [set(1, 1), set(1, 1), set(1, 1)] } } }, LEG, null), 3, 'a ticked set is never hidden');
  assert.equal(setCountFor({ gym: { counts: { 'leg-press': 99 } } }, LEG, null), MAX_SETS);
});

test('dates survive daylight-saving and month changes', () => {
  assert.equal(addDays('2026-10-31', 1), '2026-11-01');
  assert.equal(addDays('2026-11-01', 1), '2026-11-02'); // US clocks change on this day
  assert.equal(addDays('2026-03-08', 1), '2026-03-09');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('weeks run Sunday to Saturday', () => {
  assert.equal(sundayOf('2026-11-08'), '2026-11-08');
  assert.equal(sundayOf('2026-11-09'), '2026-11-08');
  assert.equal(sundayOf('2026-11-14'), '2026-11-08');
  assert.equal(nextSunday('2026-11-08'), '2026-11-08');
  assert.equal(nextSunday('2026-11-09'), '2026-11-15');
  assert.equal(nextSunday('2026-11-14'), '2026-11-15');
});

test('program weeks count from the week of the start date', () => {
  const start = '2026-11-09';
  assert.equal(programWeek('2026-11-08', start), 1);
  assert.equal(programWeek('2026-11-09', start), 1);
  assert.equal(programWeek('2026-11-14', start), 1);
  assert.equal(programWeek('2026-11-15', start), 2);
  assert.equal(programWeek('2026-11-07', start), 0);
  assert.equal(programWeek('2027-01-30', start), 12);
  assert.equal(programWeek('2027-01-31', start), 13);
  assert.equal(programWeek('2026-11-09', '2026-11-11'), 1);
});

test('only ticked sets count', () => {
  const day = { gym: gym('leg-press', [set(60, 12), set(60, 10, false)]) };
  assert.equal(setsDone(day), 1);
  assert.equal(setsDone({ gym: gym('leg-press', [null, set(60, 12)]) }), 1);
  assert.equal(setsDone(undefined), 0);
});

test('a day with only unticked drafts is empty', () => {
  assert.equal(isEmptyDay({ date: 'x', gym: gym('leg-press', [set(60, 12, false)]) }), true);
  assert.equal(isEmptyDay({ date: 'x', steps: { 'gp-watch': true } }), false);
  assert.equal(isEmptyDay({ date: 'x', steps: {} }), true);
  assert.equal(isEmptyDay({ date: 'x', gym: { swaps: { 'leg-press': 'goblet-squat' } } }), false);
  assert.equal(isEmptyDay({ date: 'x', note: '   ' }), true);
  assert.equal(isEmptyDay({ date: 'x', note: 'knee sore' }), false);
  assert.equal(isEmptyDay({ date: 'x', rest: true }), false);
});

test('gentle walks are logged but not counted toward the goal', () => {
  const day = { cardio: [{ type: 'walk', minutes: 25 }, { type: 'gentle', minutes: 40 }] };
  assert.equal(moderateMinutes(day), 25);
});

test('day status', () => {
  const ctx = { today: '2026-11-11', start: '2026-11-09' };
  const done = { gym: gym('leg-press', [set(60, 12)]) };
  const cardio = { cardio: [{ type: 'walk', minutes: 20 }] };
  assert.equal(statusOf(done, '2026-11-09', ctx), 'gym');
  assert.equal(statusOf(cardio, '2026-11-09', ctx), 'cardio');
  assert.equal(statusOf({ ...done, ...cardio }, '2026-11-09', ctx), 'both');
  assert.equal(statusOf({ rest: true }, '2026-11-09', ctx), 'rest');
  assert.equal(statusOf(undefined, '2026-11-09', ctx), 'missed', 'a planned Monday with no log');
  assert.equal(statusOf(undefined, '2026-11-11', ctx), 'open', 'today is still open');
  assert.equal(statusOf(undefined, '2026-11-12', ctx), 'future');
  assert.equal(statusOf(undefined, '2026-11-02', ctx), 'open', 'before the plan began');
});

test('optional Saturday and Sunday are never missed', () => {
  const ctx = { today: '2026-11-20', start: '2026-11-09' };
  assert.equal(statusOf(undefined, '2026-11-14', ctx), 'open');
  assert.equal(statusOf(undefined, '2026-11-15', ctx), 'open');
});

test('weekly and program totals', () => {
  const days = {
    '2026-11-09': { gym: gym('leg-press', [set(60, 12)]) },
    '2026-11-10': { cardio: [{ type: 'walk', minutes: 100 }] },
    '2026-11-14': { cardio: [{ type: 'swim', minutes: 50 }] },
    '2026-11-16': { cardio: [{ type: 'walk', minutes: 30 }] },
  };
  assert.deepEqual(weekSummary(days, '2026-11-08'), { cardio: 150, gym: 1 });
  const rows = programRows(days, '2026-11-11');
  assert.equal(rows.length, 12);
  assert.equal(rows[1].weekStart, '2026-11-15');
  assert.deepEqual(programTotals(rows), { gym: 1, cardio: 180, goalWeeks: 1 });
  const extended = programRows({ ...days, '2027-02-08': { cardio: [{ type: 'walk', minutes: 45 }] } }, '2026-11-11');
  assert.equal(extended.length, 14);
  assert.equal(extended[13].cardio, 45);
});

test('the last session is the newest earlier one with a ticked set', () => {
  const days = {
    '2026-11-09': { gym: gym('leg-press', [set(50, 12)]) },
    '2026-11-11': { gym: gym('leg-press', [set(60, 11), set(60, 10, false)]) },
    '2026-11-13': { gym: gym('leg-press', [set(70, 12, false)]) },
    '2026-11-16': { gym: gym('leg-press', [set(80, 12)]) },
  };
  const last = lastPerformance(days, 'leg-press', '2026-11-16');
  assert.equal(last.date, '2026-11-11');
  assert.deepEqual(last.sets, [set(60, 11)]);
  assert.equal(lastPerformance(days, 'seated-row', '2026-11-16'), null);
});

test('a weight increase is only suggested at the top of the range', () => {
  assert.equal(readyToIncrease({ sets: [set(60, 12), set(60, 12)] }, LEG), true);
  assert.equal(readyToIncrease({ sets: [set(60, 12), set(60, 11)] }, LEG), false);
  assert.equal(readyToIncrease({ sets: [set(60, 12)] }, LEG), false);
  assert.equal(readyToIncrease(null, LEG), false);
  assert.equal(readyToIncrease({ sets: [set(0, 12), set(0, 12)] }, LEG), false);
  assert.equal(readyToIncrease({ sets: [set(null, 40), set(null, 40)] }, PLANK), false);
});

test('last cardio skips gentle walks', () => {
  const days = {
    '2026-11-09': { cardio: [{ type: 'cycle', minutes: 25 }] },
    '2026-11-10': { cardio: [{ type: 'gentle', minutes: 10 }] },
  };
  assert.equal(lastCardio(days, '2026-11-11').type, 'cycle');
});

test('history charts the best ticked set', () => {
  const days = {
    '2026-11-11': { gym: gym('leg-press', [set(60, 12), set(70, 10)]) },
    '2026-11-09': { gym: gym('leg-press', [set(50, 12), set(90, 10, false)]) },
    '2026-11-13': { gym: gym('plank', [set(null, 30), set(null, 25)]) },
  };
  assert.deepEqual(exerciseHistory(days, LEG).map(p => [p.date, p.value]), [['2026-11-09', 50], ['2026-11-11', 70]]);
  assert.deepEqual(exerciseHistory(days, PLANK).map(p => p.value), [30]);
});

test('backups round-trip', () => {
  const days = [{ date: '2026-11-09', gym: { sets: { 'db-row': [set(30, 12)] }, swaps: { 'seated-row': 'db-row' } }, steps: { 'gp-watch': true, 'gs-quad': true }, cardio: [{ id: 'a', type: 'walk', minutes: 20, hr: 110, talk: true }], note: 'good' }];
  const settings = { startDate: '2026-11-09', rest: 75, beep: false };
  const out = parseBackup(makeBackup(days, settings, '2026-11-09T00:00:00Z'));
  assert.deepEqual(out.days, days);
  assert.deepEqual(out.settings, settings);
});

test('backups cap sets and keep valid set counts', () => {
  const file = JSON.stringify({
    app: 'workout-tracker', days: [{
      date: '2026-11-09', gym: {
        sets: { 'leg-press': Array.from({ length: 20 }, () => set(60, 12)) },
        counts: { 'leg-press': 3, 'chest-press': 99, nope: 2, plank: 1.5 },
      }
    }]
  });
  const [day] = parseBackup(file).days;
  assert.equal(day.gym.sets['leg-press'].length, MAX_SETS);
  assert.deepEqual(day.gym.counts, { 'leg-press': 3 });
});

test('a day follows the routine and its own changes', () => {
  const routine = ['leg-press', 'plank'];
  assert.deepEqual(dayExerciseIds({}, routine), routine);
  assert.deepEqual(dayExerciseIds({ gym: { skip: ['plank'] } }, routine), ['leg-press']);
  assert.deepEqual(dayExerciseIds({ gym: { extra: ['db-row'] } }, routine), ['leg-press', 'plank', 'db-row']);
  assert.deepEqual(dayExerciseIds({ gym: { extra: ['plank'] } }, routine), routine, 'never listed twice');
});

test('logged work stays on its day after the routine changes', () => {
  const day = { gym: { sets: { 'seated-row': [set(50, 12)], 'leg-curl': [set(30, 12, false)] } } };
  assert.deepEqual(dayExerciseIds(day, ['plank']), ['plank', 'seated-row'], 'unticked drafts do not hold a place');
  const swapped = { gym: { swaps: { 'leg-press': 'goblet-squat' }, sets: { 'goblet-squat': [set(25, 12)] } } };
  assert.deepEqual(dayExerciseIds(swapped, ['plank']), ['plank', 'leg-press'], 'a swap stays under its exercise');
});

test('a day with only routine changes is kept', () => {
  assert.equal(isEmptyDay({ date: 'x', gym: { skip: ['plank'] } }), false);
  assert.equal(isEmptyDay({ date: 'x', gym: { extra: ['db-row'] } }), false);
  assert.equal(isEmptyDay({ date: 'x', gym: { skip: [], extra: [] } }), true);
});

test('custom exercises get targets from their type', () => {
  const custom = [{ id: 'custom-a', name: 'Crunch', kind: 'reps' }, { id: 'custom-b', name: 'Wall sit', kind: 'time' }, { id: 'custom-c', name: 'Curl', kind: 'weight' }];
  assert.equal(lookupMove(custom, 'custom-a').weighted, false);
  assert.equal(lookupMove(custom, 'custom-b').unit, 'sec');
  assert.equal(lookupMove(custom, 'custom-c').weighted, true);
  assert.equal(target(customMove(custom[0])), '2 × 10–12');
  assert.equal(lookupMove(custom, 'leg-press').name, 'Leg press machine');
  assert.equal(lookupMove(custom, 'custom-z'), undefined);
});

test('backups keep the routine and custom exercises, and drop bad ones', () => {
  const file = JSON.stringify({
    app: 'workout-tracker',
    settings: {
      routine: ['leg-press', 'custom-a', 'custom-gone', 'leg-press', 5],
      custom: [{ id: 'custom-a', name: ' Crunch ', kind: 'reps' }, { id: 'evil', name: 'x', kind: 'reps' }, { id: 'custom-b', name: '', kind: 'reps' }, { id: 'custom-c', name: 'y', kind: 'magic' }],
    },
    days: [{ date: '2026-11-09', gym: { sets: { 'custom-a': [set(null, 10)], 'custom-gone': [set(null, 10)] }, skip: ['plank', 'nope'], extra: ['custom-a', 7] } }],
  });
  const { settings, days } = parseBackup(file);
  assert.deepEqual(settings.custom, [{ id: 'custom-a', name: 'Crunch', kind: 'reps' }]);
  assert.deepEqual(settings.routine, ['leg-press', 'custom-a']);
  assert.deepEqual(Object.keys(days[0].gym.sets), ['custom-a']);
  assert.deepEqual(days[0].gym.skip, ['plank']);
  assert.deepEqual(days[0].gym.extra, ['custom-a']);
});

test('an empty routine survives a backup', () => {
  const file = JSON.stringify({ app: 'workout-tracker', settings: { routine: [] }, days: [] });
  assert.deepEqual(parseBackup(file).settings.routine, []);
});

const rated = (effort, ...pairs) => ({ effort, sets: pairs.map(([w, v]) => set(w, v)) });
const LATER = { week: 5, step: 5 };

test('no suggestion without a rating or a last session', () => {
  assert.equal(suggestNext(LEG, null, LATER), null);
  assert.equal(suggestNext(LEG, { sets: [set(60, 12)] }, LATER), null);
  assert.equal(suggestNext(LEG, { effort: 'good', sets: [] }, LATER), null);
  assert.equal(suggestNext(LEG, rated('good', [null, 12]), LATER), null);
  assert.equal(suggestNext(LEG, rated('good', [0, 12]), LATER), null);
});

test('weight only goes up from the top of the range', () => {
  const up = suggestNext(LEG, rated('good', [60, 12], [60, 12]), LATER);
  assert.deepEqual([up.action, up.weight, up.value], ['increase', 65, 10]);
  const short = suggestNext(LEG, rated('good', [60, 12]), LATER);
  assert.deepEqual([short.action, short.weight], ['hold', 60], 'fewer sets than planned is not the top');
});

test('reps climb before weight does', () => {
  const good = suggestNext(LEG, rated('good', [60, 11], [60, 10]), LATER);
  assert.deepEqual([good.action, good.weight, good.value], ['hold', 60, 11]);
  const easy = suggestNext(LEG, rated('easy', [60, 10], [60, 10]), LATER);
  assert.deepEqual([easy.action, easy.weight, easy.value], ['hold', 60, 12]);
});

test('weeks 1 and 2 hold the weight unless it was clearly too light', () => {
  const good = suggestNext(LEG, rated('good', [60, 12], [60, 12]), { week: 1, step: 5 });
  assert.deepEqual([good.action, good.weight, good.value], ['hold', 60, 12]);
  assert.match(good.text, /technique/);
  assert.equal(suggestNext(LEG, rated('good', [60, 12], [60, 12]), { week: 3, step: 5 }).action, 'increase');
  assert.equal(suggestNext(LEG, rated('easy', [60, 12], [60, 12]), { week: 1, step: 5 }).weight, 65);
});

test('hard holds, and missing the range or losing form drops the weight', () => {
  const hard = suggestNext(LEG, rated('hard', [60, 10], [60, 10]), LATER);
  assert.deepEqual([hard.action, hard.weight, hard.value], ['hold', 60, 10]);
  const missed = suggestNext(LEG, rated('hard', [60, 8], [60, 7]), LATER);
  assert.deepEqual([missed.action, missed.weight, missed.value], ['decrease', 50, 10]);
  const form = suggestNext(LEG, rated('max', [60, 12], [60, 12]), LATER);
  assert.deepEqual([form.action, form.weight, form.value], ['decrease', 50, 10]);
});

test('weight changes respect the smallest jump', () => {
  const step = n => ({ week: 5, step: n });
  assert.equal(suggestNext(LEG, rated('good', [60, 12], [60, 12]), step(10)).weight, 70);
  assert.equal(suggestNext(LEG, rated('good', [60, 12], [60, 12]), step(2.5)).weight, 62.5);
  assert.equal(suggestNext(LEG, rated('max', [60, 12]), step(2.5)).weight, 52.5);
  assert.equal(suggestNext(LEG, rated('max', [65, 12]), step(10)).weight, 50);
});

test('weight never drops below one jump', () => {
  const tiny = suggestNext(LEG, rated('max', [5, 12]), LATER);
  assert.deepEqual([tiny.action, tiny.weight], ['hold', 5]);
});

test('the last set sets the working weight', () => {
  assert.equal(suggestNext(LEG, rated('good', [50, 12], [60, 12]), LATER).weight, 65);
});

test('timed and bodyweight exercises change reps or seconds, never weight', () => {
  const PUSH = moveById('incline-pushup');
  assert.deepEqual(suggestNext(PLANK, rated('good', [null, 30], [null, 25]), LATER).value, 30);
  assert.equal(suggestNext(PLANK, rated('good', [null, 30]), LATER).weight, null);
  assert.equal(suggestNext(PUSH, rated('easy', [null, 10], [null, 10]), LATER).value, 12);
  assert.equal(suggestNext(PUSH, rated('good', [null, 10], [null, 10]), LATER).value, 11);
  assert.equal(suggestNext(PLANK, rated('hard', [null, 25]), LATER).value, 25);
  assert.equal(suggestNext(PLANK, rated('max', [null, 20]), LATER).value, 20, 'not below the range');
  const top = suggestNext(PLANK, rated('easy', [null, 40], [null, 40]), LATER);
  assert.equal(top.value, 40);
  assert.match(top.text, /top of the range/);
});

test('the last session carries its rating', () => {
  const days = { '2026-11-09': { gym: { sets: { 'leg-press': [set(60, 12)] }, effort: { 'leg-press': 'hard' } } } };
  assert.equal(lastPerformance(days, 'leg-press', '2026-11-11').effort, 'hard');
});

test('backups keep valid ratings and the weight jump', () => {
  const file = JSON.stringify({
    app: 'workout-tracker', settings: { step: 10 }, days: [{
      date: '2026-11-09', gym: {
        sets: { 'leg-press': [set(60, 12)] }, effort: { 'leg-press': 'hard', 'chest-press': 'nope', ghost: 'easy' },
      }
    }]
  });
  const { days, settings } = parseBackup(file);
  assert.deepEqual(days[0].gym.effort, { 'leg-press': 'hard' });
  assert.equal(settings.step, 10);
  assert.equal(parseBackup(JSON.stringify({ app: 'workout-tracker', settings: { step: 7 }, days: [] })).settings.step, undefined);
});

test('bad backups are refused', () => {
  assert.throws(() => parseBackup('not json'), /not a Workout Tracker backup/);
  assert.throws(() => parseBackup('{"app":"other","days":[]}'), /not a Workout Tracker backup/);
  assert.throws(() => parseBackup('{"app":"workout-tracker"}'), /not a Workout Tracker backup/);
  assert.throws(() => parseBackup('null'), /not a Workout Tracker backup/);
});

test('backups drop anything unexpected', () => {
  const file = JSON.stringify({
    app: 'workout-tracker',
    settings: { startDate: 'soon', rest: 5000, beep: 'yes' },
    days: [
      { date: 'bad' },
      { date: '2026-11-10', steps: { 'gp-watch': true, nope: true, 'gp-legs': 'yes' }, gym: { swaps: { 'leg-press': 'db-row', 'seated-row': 'db-row', plank: 'nope' } } },
      { date: '2026-11-09', evil: 1, gym: { sets: { nope: [set(1, 1)], 'leg-press': [set(-5, 'x'), set(60, 12), set(70, 12)] } }, cardio: [{ type: 'teleport', minutes: 9 }, { type: 'walk', minutes: -1 }, { type: 'walk', minutes: 20 }] },
    ],
  });
  const { days, settings } = parseBackup(file);
  assert.deepEqual(settings, {});
  assert.equal(days.length, 2);
  assert.deepEqual(days[0].steps, { 'gp-watch': true }, 'unknown or untrue steps are dropped');
  assert.deepEqual(days[0].gym.swaps, { 'seated-row': 'db-row' }, 'a swap must belong to its exercise');
  const day = days[1];
  assert.equal(day.evil, undefined);
  assert.deepEqual(Object.keys(day.gym.sets), ['leg-press']);
  assert.equal(day.gym.sets['leg-press'].length, 3, 'added sets are kept');
  assert.deepEqual(day.gym.sets['leg-press'][0], { weight: null, value: null, done: true });
  assert.equal(day.cardio.length, 1);
});

test('daily reminders describe the workout day, respect time/days/completion, and export ICS', () => {
  assert.equal(DEFAULT_REMINDER.time, '16:00');
  assert.equal(reminderFor('2026-11-09').title, 'Gym day: Full-body machine workout');
  assert.equal(reminderFor('2026-11-10').title, 'Cardio day: Brisk walk or cycling');
  assert.equal(reminderFor('2026-11-15').title, 'Rest day: Rest or gentle walk');

  const reminder = { enabled: true, time: '16:00', days: [1, 2, 3, 4, 5, 6] };
  assert.equal(reminderDue({ reminder, date: '2026-11-09', nowTime: '15:59', day: undefined, lastSent: null }), false);
  assert.equal(reminderDue({ reminder, date: '2026-11-09', nowTime: '16:00', day: undefined, lastSent: null }), true);
  assert.equal(reminderDue({ reminder: { ...reminder, enabled: false }, date: '2026-11-09', nowTime: '16:00', day: undefined, lastSent: null }), false);
  assert.equal(reminderDue({ reminder, date: '2026-11-15', nowTime: '16:00', day: undefined, lastSent: null }), false, 'Sunday excluded');
  assert.equal(reminderDue({ reminder, date: '2026-11-09', nowTime: '16:30', day: undefined, lastSent: '2026-11-09' }), false, 'already sent today');
  assert.equal(reminderDue({ reminder, date: '2026-11-09', nowTime: '16:30', day: { gym: gym('leg-press', [set(60, 12)]) }, lastSent: null }), false, 'gym already logged');
  assert.equal(reminderDue({ reminder, date: '2026-11-10', nowTime: '16:30', day: { cardio: [{ type: 'walk', minutes: 20 }] }, lastSent: null }), false, 'cardio already logged');
  assert.equal(reminderDue({ reminder, date: '2026-11-09', nowTime: '16:30', day: { rest: true }, lastSent: null }), false, 'marked as rest day');

  const sanitized = cleanSettings({ reminder: { enabled: true, time: '16:30', days: [1, 3, 5, 99, 1] } });
  assert.deepEqual(sanitized.reminder, { enabled: true, time: '16:30', days: [1, 3, 5] });
  assert.equal(cleanSettings({ reminder: { enabled: false, time: '25:99', days: [] } }).reminder.time, '16:00');

  const parsed = parseBackup(makeBackup([], sanitized, '2026-11-09T00:00:00Z'));
  assert.deepEqual(parsed.settings.reminder, { enabled: true, time: '16:30', days: [1, 3, 5] });

  const ics = makeCalendar({ startDate: '2026-11-09', reminder: { enabled: true, time: '16:00', days: [1, 2] }, today: '2026-11-09' });
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /DTSTART:20261109T160000/);
  assert.match(ics, /SUMMARY:Gym day: Full-body machine workout/);
  assert.match(ics, /SUMMARY:Cardio day: Brisk walk or cycling/);
  assert.match(ics, /BEGIN:VALARM/);
});

test('every built-in exercise and non-watch routine step has art and every non-plank exercise animates', () => {
  const steps = Object.values(ROUTINES).flatMap(r => r.steps.filter(s => !s.watch));
  const noArt = [...MOVES, ...steps].filter(m => !hasArt(m.id)).map(m => m.id);
  assert.deepEqual(noArt, []);
  const noAnim = MOVES.filter(m => m.id !== 'plank' && !hasAnimation(m.id)).map(m => m.id);
  assert.deepEqual(noAnim, []);
});

test('every exercise and routine step draws the figure with valid numbers', () => {
  const steps = Object.values(ROUTINES).flatMap(r => r.steps.filter(s => !s.watch));
  for (const step of [...MOVES, ...steps]) {
    for (const t of [0, 0.3, 0.5, 1, 1.5, 2]) {
      const specs = panelSpecs(step.id, t);
      assert.ok(specs.some(s => s.attrs.class === 'art-skin'), `${step.id} uses the detailed figure`);
      assert.doesNotMatch(JSON.stringify(specs), /NaN|undefined|null/, `${step.id} at ${t}`);
    }
  }
});

test('repeating drawings loop without a jump, and circles change direction', () => {
  for (const id of ['gs-walk', 'gp-cardio', 'gp-arms', 'gp-hips', 'up-rolls']) {
    assert.deepEqual(panelSpecs(id, 0), panelSpecs(id, 2), `${id} ends where it starts`);
  }
  assert.ok(momentOf('gp-arms', 150).t < momentOf('gp-arms', 300).t);
  assert.ok(momentOf('gp-arms', 3150).t > momentOf('gp-arms', 3300).t);
  assert.equal(momentOf('gp-arms', 150).label, 'Circle arms forward');
  assert.equal(momentOf('gp-arms', 3150).label, 'Circle arms back');
});

test('sync-merge.ts: chunks days monthly and merges multi-device edits, tombstones, settings, and theme', () => {
  const localLedger = emptyWorkoutSyncLedger();
  localLedger.days['2026-11-11'] = 500;
  localLedger.days['2026-11-09'] = 100;
  localLedger.settingsUpdatedAt = 200;

  const dLocalNewer = { date: '2026-11-11', gym: gym('chest-press', [set(50, 12)]), note: 'Local PR' };
  const dToDelete = { date: '2026-11-09', rest: true };

  assert.equal(dayChunkId('2026-11-11'), 'days-2026-11');
  const exported = buildWorkoutChunks({
    days: [dLocalNewer, dToDelete],
    settings: normalizeWorkoutSettings({ startDate: '2026-11-02', rest: 90 }),
    ledger: localLedger,
    uiPrefs: { theme: 'system' },
  });
  assert.deepEqual(exported.map(c => c.chunkId).sort(), ['days-2026-11', 'settings']);

  const merged = mergeWorkoutChunks(
    {
      days: [dLocalNewer, dToDelete],
      settings: normalizeWorkoutSettings({ startDate: '2026-11-02', rest: 90 }),
      ledger: localLedger,
      uiPrefs: { theme: 'system' },
    },
    [
      {
        chunkId: 'days-2026-11',
        updatedAt: 900,
        deleted: false,
        data: {
          v: 1,
          kind: 'days',
          records: {
            '2026-11-11': { item: { date: '2026-11-11', note: 'Older remote' }, _updatedAt: 100 },
            '2026-11-09': { _deleted: true, _updatedAt: 600 },
            '2026-11-12': {
              item: { date: '2026-11-12', cardio: [{ id: 'c1', type: 'walk', minutes: 30, hr: 120, talk: true }] },
              _updatedAt: 700,
            },
          },
        },
      },
      {
        chunkId: SETTINGS_CHUNK_ID,
        updatedAt: 900,
        deleted: false,
        data: {
          v: 1,
          kind: 'settings',
          value: normalizeWorkoutSettings({ startDate: '2026-11-02', rest: 75, step: 10 }),
          uiPrefs: { theme: 'dim' },
          _updatedAt: 800,
        },
      },
    ],
  );

  assert.equal(merged.changed, true);
  assert.deepEqual(merged.localWinsChunks, ['days-2026-11']);
  assert.equal(merged.days.find(d => d.date === '2026-11-11')?.note, 'Local PR');
  assert.equal(merged.days.find(d => d.date === '2026-11-09'), undefined);
  assert.equal(merged.ledger.deletedDays['2026-11-09'], 600);
  assert.equal(merged.days.find(d => d.date === '2026-11-12')?.cardio?.[0].minutes, 30);
  assert.equal(merged.settings.rest, 75);
  assert.equal(merged.settings.step, 10);
  assert.equal(merged.uiPrefs?.theme, 'dim');
});

test('workout modes cover cardio, full body, upper body, and lower body with valid home swaps', () => {
  assert.deepEqual(DAY_MODES, ['cardio', 'full-body', 'upper-body', 'lower-body']);
  assert.deepEqual(WORKOUT_MODES.map(m => m.id), DAY_MODES);
  for (const split of GYM_SPLITS) {
    const ids = SPLIT_EXERCISES[split];
    assert.ok(ids.length >= 4, `${split} has a complete session`);
    for (const id of ids) {
      const move = moveById(id);
      assert.ok(move, `${id} exists`);
      assert.ok(homeMoveFor(move)?.home, `${id} has a home swap`);
      assert.ok(hasArt(id), `${id} has art`);
    }
  }
  assert.deepEqual(SPLIT_EXERCISES['upper-body'], ['chest-press', 'lat-pulldown', 'seated-row', 'shoulder-press', 'plank']);
  assert.deepEqual(SPLIT_EXERCISES['lower-body'], ['leg-press', 'leg-curl', 'back-extension', 'leg-press-calf', 'plank']);
});

test('per-day mode overrides resolve plan, gym split, completion, reminders, and empty-day checks', () => {
  // 2026-11-09 Mon (gym), 2026-11-10 Tue (cardio), 2026-11-15 Sun (rest)
  assert.equal(scheduledModeFor('2026-11-09'), 'full-body');
  assert.equal(scheduledModeFor('2026-11-10'), 'cardio');
  assert.equal(scheduledModeFor('2026-11-15'), null);

  assert.equal(effectiveModeFor('2026-11-09', undefined), 'full-body');
  assert.equal(effectiveModeFor('2026-11-09', { mode: 'upper-body' }), 'upper-body');
  assert.equal(effectiveModeFor('2026-11-09', { mode: 'upper-body', rest: true }), null);

  assert.equal(activeGymSplitFor('2026-11-10', undefined), 'full-body');
  assert.equal(activeGymSplitFor('2026-11-10', { mode: 'lower-body' }), 'lower-body');
  assert.equal(activeGymSplitFor('2026-11-09', { mode: 'cardio' }), 'full-body');

  assert.equal(effectivePlanFor('2026-11-09', { mode: 'cardio' }).kind, 'cardio');
  assert.equal(effectivePlanFor('2026-11-10', { mode: 'upper-body' }).title, 'Upper-body workout');
  assert.equal(effectivePlanFor('2026-11-15', { mode: 'lower-body' }).optional, true);
  assert.equal(effectivePlanFor('2026-11-14', undefined).title, 'Brisk walk, cycle or swim');

  // Switching Monday to cardio requires cardio to mark done and updates reminders.
  assert.equal(planDone('2026-11-09', { mode: 'cardio' }), false);
  assert.equal(planDone('2026-11-09', { mode: 'cardio', cardio: [{ id: 'c1', type: 'walk', minutes: 20, hr: null, talk: true }] }), true);
  assert.equal(reminderFor('2026-11-09', { mode: 'cardio' }).title, 'Cardio day: Brisk walk or cycling');
  assert.equal(reminderFor('2026-11-10', { mode: 'upper-body' }).title, 'Gym day: Upper-body workout');

  // Switching Tuesday to upper-body requires gym sets to mark done.
  assert.equal(planDone('2026-11-10', { mode: 'upper-body' }), false);
  assert.equal(planDone('2026-11-10', { mode: 'upper-body', gym: gym('shoulder-press', [set(40, 12)]) }), true);
  assert.equal(
    reminderDue({
      reminder: { enabled: true, time: '16:00', days: [2] },
      date: '2026-11-10',
      nowTime: '16:30',
      day: { mode: 'upper-body', gym: gym('shoulder-press', [set(40, 12)]) },
      lastSent: null,
    }),
    false,
  );

  // Mode override alone keeps a day from being pruned as empty.
  assert.equal(isEmptyDay({ date: '2026-11-09', mode: 'upper-body' }), false);
  assert.equal(isEmptyDay({ date: '2026-11-09' }), true);
});

test('per-split routines customize independently and round-trip through backups and cloud sync', () => {
  const base = normalizeWorkoutSettings({ startDate: '2026-11-09' });
  const upperCustom = withSplitRoutine(base, 'upper-body', ['chest-press', 'shoulder-press']);
  const lowerCustom = withSplitRoutine(upperCustom, 'lower-body', ['leg-press', 'back-extension']);

  assert.deepEqual(routineIdsForSplit(lowerCustom, 'full-body'), [...SPLIT_EXERCISES['full-body']]);
  assert.deepEqual(routineIdsForSplit(lowerCustom, 'upper-body'), ['chest-press', 'shoulder-press']);
  assert.deepEqual(routineIdsForSplit(lowerCustom, 'lower-body'), ['leg-press', 'back-extension']);

  const backupDays = [
    { date: '2026-11-09', mode: 'upper-body', gym: gym('shoulder-press', [set(35, 12)]) },
    { date: '2026-11-10', mode: 'cardio' },
  ];
  const parsed = parseBackup(makeBackup(backupDays, lowerCustom, '2026-11-11T00:00:00Z'));
  assert.deepEqual(parsed.settings.splitRoutines, {
    'upper-body': ['chest-press', 'shoulder-press'],
    'lower-body': ['leg-press', 'back-extension'],
  });
  assert.equal(parsed.days[0].mode, 'upper-body');
  assert.equal(parsed.days[1].mode, 'cardio');

  // Invalid modes and unknown exercises in splitRoutines are dropped safely.
  const dirty = parseBackup(JSON.stringify({
    app: 'workout-tracker',
    settings: {
      splitRoutines: {
        'upper-body': ['chest-press', 'nonexistent', 'chest-press'],
        'lower-body': [],
        'full-body': ['plank'],
      },
    },
    days: [
      { date: '2026-11-09', mode: 'yoga', note: 'keep note' },
      { date: '2026-11-10', mode: 'lower-body' },
    ],
  }));
  assert.deepEqual(dirty.settings.splitRoutines, { 'upper-body': ['chest-press'], 'lower-body': [] });
  assert.equal(dirty.days[0].mode, undefined);
  assert.equal(dirty.days[1].mode, 'lower-body');

  // Cloud sync preserves mode and splitRoutines.
  const merged = mergeWorkoutChunks(
    {
      days: [],
      settings: base,
      ledger: emptyWorkoutSyncLedger(),
    },
    [
      {
        chunkId: 'days-2026-11',
        updatedAt: 500,
        deleted: false,
        data: {
          v: 1,
          kind: 'days',
          records: {
            '2026-11-09': { item: { date: '2026-11-09', mode: 'lower-body' }, _updatedAt: 400 },
          },
        },
      },
      {
        chunkId: SETTINGS_CHUNK_ID,
        updatedAt: 500,
        deleted: false,
        data: {
          v: 1,
          kind: 'settings',
          value: lowerCustom,
          _updatedAt: 400,
        },
      },
    ],
  );
  assert.equal(merged.days.find(d => d.date === '2026-11-09')?.mode, 'lower-body');
  assert.deepEqual(merged.settings.splitRoutines, lowerCustom.splitRoutines);
});

test('2027 schedule cutover preserves earlier 2026 logs and activates Dec 23, 2026 with Mon/Thu/Sat splits and 150 min/wk cardio', () => {
  assert.equal(is2027Plan('2026-12-22'), false);
  assert.equal(is2027Plan('2026-12-23'), true);
  assert.equal(is2027Plan(PLAN_2027_START), true);
  assert.equal(SCHEDULE_2027.length, 7);
  assert.equal(BLOCKS_2027.length, 4);
  assert.ok(PROGRESSION_NOTES.length >= 4);
  assert.ok(MISSED_DAY_NOTES.length >= 4);

  // Non-optional scheduled cardio in 2027 totals 150 min/wk (20 + 45 + 20 + 20 + 45).
  const scheduledModCardio = SCHEDULE_2027.filter(s => !s.optional).reduce((n, s) => n + (s.minutes || 0), 0);
  assert.equal(scheduledModCardio, 150);

  // Gym days are Mon(1), Thu(4), Sat(6) with >=48h (2 days) spacing everywhere, including Sat->Mon.
  const gymDays = SCHEDULE_2027.map((s, i) => (s.kind === 'gym' ? i : -1)).filter(i => i >= 0);
  assert.deepEqual(gymDays, [1, 4, 6]);
  for (let i = 0; i < gymDays.length; i++) {
    const gap = (gymDays[(i + 1) % gymDays.length] - gymDays[i] + 7) % 7;
    assert.ok(gap >= 2, `gym gap ${gap} days must be >= 2`);
  }

  // Pre-cutover dates (<= 2026-12-22) keep legacy schedule.
  assert.equal(scheduledModeFor('2026-12-21'), 'full-body'); // Mon
  assert.equal(scheduledModeFor('2026-12-22'), 'cardio'); // Tue

  // Post-cutover dates (>= 2026-12-23) apply Mon Upper+20m, Tue Cardio 45m, Wed Flex, Thu Lower+20m, Fri Flex, Sat Full+20m, Sun Cardio 45m.
  assert.equal(scheduledModeFor('2026-12-23'), null); // Wed Flex
  assert.equal(scheduledModeFor('2026-12-24'), 'lower-body'); // Thu Lower
  assert.equal(scheduledModeFor('2026-12-25'), null); // Fri Flex
  assert.equal(scheduledModeFor('2026-12-26'), 'full-body'); // Sat Full
  assert.equal(scheduledModeFor('2026-12-27'), 'cardio'); // Sun Cardio
  assert.equal(scheduledModeFor('2026-12-28'), 'upper-body'); // Mon Upper
  assert.equal(scheduledModeFor('2027-01-01'), null); // Fri Flex
  assert.equal(scheduledModeFor('2027-01-02'), 'full-body'); // Sat Full
  assert.equal(scheduledModeFor('2027-01-03'), 'cardio'); // Sun Cardio
  assert.equal(scheduledModeFor('2027-01-04'), 'upper-body'); // Mon Upper
  assert.equal(scheduledModeFor('2027-01-05'), 'cardio'); // Tue Cardio
  assert.equal(scheduledModeFor('2027-01-06'), null); // Wed Flex
  assert.equal(scheduledModeFor('2027-01-07'), 'lower-body'); // Thu Lower

  assert.equal(activeGymSplitFor('2027-01-04', undefined), 'upper-body');
  assert.equal(activeGymSplitFor('2027-01-07', undefined), 'lower-body');
  assert.equal(activeGymSplitFor('2027-01-02', undefined), 'full-body');
  assert.equal(activeGymSplitFor('2027-01-04', { mode: 'lower-body' }), 'lower-body');

  assert.equal(effectivePlanFor('2027-01-04', undefined).title, 'Upper-body workout + 10 min brisk walk');
  assert.equal(effectivePlanFor('2027-01-07', undefined).title, 'Lower-body workout + 10 min brisk walk');
  assert.equal(effectivePlanFor('2027-01-02', undefined).title, 'Full-body workout + 10 min brisk walk');
  assert.equal(effectivePlanFor('2027-01-05', undefined).minutes, 35);
  assert.equal(effectivePlanFor('2027-01-03', undefined).minutes, 35);
  assert.equal(effectivePlanFor('2027-01-04', undefined).minutes, 10);
  assert.equal(scheduleForDate('2027-01-06', 3).optional, true);
  assert.equal(scheduleForDate('2027-01-01', 5).optional, true);

  // Wed and Fri are never missed after cutover; Mon/Tue/Thu/Sat/Sun are planned.
  const ctx2027 = { today: '2027-01-12', start: '2026-11-09' };
  assert.equal(statusOf(undefined, '2027-01-06', ctx2027), 'open'); // Wed optional
  assert.equal(statusOf(undefined, '2027-01-01', ctx2027), 'open'); // Fri optional
  assert.equal(statusOf(undefined, '2027-01-04', ctx2027), 'missed'); // Mon Upper
  assert.equal(statusOf(undefined, '2027-01-02', ctx2027), 'missed'); // Sat Full
  assert.equal(statusOf(undefined, '2027-01-03', ctx2027), 'missed'); // Sun Cardio

  // Main lifts target 3 sets starting Dec 23, 2026; new accessories stay at 2 sets; pre-cutover stays 2.
  const chest = moveById('chest-press');
  const goblet = moveById('goblet-squat');
  const shoulder = moveById('shoulder-press');
  assert.equal(plannedSetsFor(chest, '2026-12-22'), 2);
  assert.equal(plannedSetsFor(chest, '2026-12-23'), 3);
  assert.equal(plannedSetsFor(chest, '2027-01-01'), 3);
  assert.equal(plannedSetsFor(goblet, '2027-01-04'), 3);
  assert.equal(plannedSetsFor(PLANK, '2027-01-04'), 3);
  assert.equal(plannedSetsFor(shoulder, '2027-01-04'), 2);
  assert.equal(plannedSetsFor(moveById('back-extension'), '2027-01-07'), 2);
  assert.equal(plannedSetsFor(moveById('leg-press-calf'), '2027-01-07'), 2);
  assert.equal(setCountFor({ date: '2027-01-04' }, chest, null), 3);
  assert.equal(setCountFor({ date: '2026-12-22' }, chest, null), 2);
  assert.equal(suggestNext(chest, rated('good', [80, 12], [80, 12]), { week: 5, step: 5, date: '2027-01-04' }).action, 'hold');
  assert.equal(suggestNext(chest, rated('good', [80, 12], [80, 12], [80, 12]), { week: 5, step: 5, date: '2027-01-04' }).action, 'increase');
});

test('2027 cardio goal ramp, holiday floors, 85% consistency goal, quarterly partition, monthly rows, and return-from-break helper', () => {
  assert.equal(cardioGoalForWeek('2026-12-13', '2026-12-19'), 150);
  assert.equal(weekCardioGoal('2026-12-20'), 100); // ends 2026-12-26 (early start week)
  assert.equal(weekCardioGoal('2026-12-27'), 100); // ends 2027-01-02
  assert.equal(weekCardioGoal('2027-01-24'), 100); // ends 2027-01-30
  assert.equal(weekCardioGoal('2027-01-31'), 125); // ends 2027-02-06
  assert.equal(weekCardioGoal('2027-02-21'), 125); // ends 2027-02-27
  assert.equal(weekCardioGoal('2027-02-28'), 150); // ends 2027-03-06

  // Holiday floor weeks step down to 75 min.
  assert.equal(CONSISTENCY_TARGET, 0.85);
  assert.equal(consistencyGoal(159), 135);
  assert.equal(consistencyGoal(53), 45);
  for (const sun of HOLIDAY_WEEKS_2027) {
    assert.equal(weekCardioGoal(sun), HOLIDAY_CARDIO_GOAL);
  }
  assert.equal(programTotals([{ week: 48, weekStart: '2027-11-21', gym: 2, cardio: 80, goal: weekCardioGoal('2027-11-21') }]).goalWeeks, 1);

  assert.equal(blockOfDate('2027-01-15')?.label, 'Q1');
  assert.equal(blockOfDate('2027-04-15')?.label, 'Q2');
  assert.equal(blockOfDate('2027-08-01')?.label, 'Q3');
  assert.equal(blockOfDate('2027-12-20')?.label, 'Q4');
  assert.equal(yearQuarter('2027-03-31'), 1);
  assert.equal(yearQuarter('2027-04-01'), 2);
  assert.equal(yearWeekNumber('2027-01-01'), 1);
  assert.equal(yearWeekNumber('2027-01-03'), 2);

  const days = {
    '2027-01-02': { gym: gym('chest-press', [set(80, 12)]), cardio: [{ id: 'c1', type: 'walk', minutes: 105, hr: 112, talk: true }] },
    '2027-02-03': { cardio: [{ id: 'c2', type: 'cycle', minutes: 130, hr: 118, talk: true }] },
    '2027-03-04': { cardio: [{ id: 'c3', type: 'walk', minutes: 140, hr: 110, talk: true }] },
    '2027-03-10': { gym: gym('leg-press', [set(120, 12)]) },
    '2027-12-30': { gym: gym('plank', [set(null, 45)]), cardio: [{ id: 'c4', type: 'walk', minutes: 60, hr: null, talk: false }] },
  };

  // Every week in yearRows(2027) belongs to exactly one quarter.
  const allWeeks = yearRows(days, 2027);
  const partitioned = [1, 2, 3, 4].flatMap(q => quarterRows(days, 2027, q));
  assert.equal(partitioned.length, allWeeks.length);
  assert.equal(new Set(partitioned.map(r => r.weekStart)).size, allWeeks.length);
  assert.equal(quarterOfWeek('2026-12-27', 2027), 1);
  assert.equal(quarterOfWeek('2027-12-26', 2027), 4);

  const q1 = quarterRows(days, 2027, 1);
  assert.equal(q1[0].weekStart, '2026-12-27');
  assert.equal(q1[0].cardio, 105);
  assert.equal(q1[0].goal, 100);
  const q1Totals = programTotals(q1);
  assert.equal(q1Totals.gym, 2);
  assert.equal(q1Totals.cardio, 375);
  // Jan (105>=100) and Feb (130>=125) pass; Mar (140<150) does not.
  assert.equal(q1Totals.goalWeeks, 2);

  const months = yearMonthRows(days, 2027);
  assert.equal(months.length, 12);
  assert.deepEqual(months[0], { month: '2027-01', label: 'Jan', gym: 1, cardio: 105, activeDays: 1, sets: 1 });
  assert.equal(months[1].cardio, 130);
  assert.equal(months[2].gym, 1);
  assert.equal(months[11].cardio, 60);

  assert.equal(daysSinceLastGym({}, '2027-01-04'), null);
  assert.equal(daysSinceLastGym(days, '2027-01-03'), 1);
  assert.equal(daysSinceLastGym(days, '2027-01-09'), 7);
  assert.equal(daysSinceLastGym(days, '2027-01-16'), 14);
});

test('planned cardio minutes add up to every 2027 week goal, and holiday weeks cover their floor', () => {
  for (const row of yearRows({}, 2027)) {
    const planned = weekDates(row.weekStart)
      .map(d => scheduleForDate(d, weekdayOf(d)))
      .filter(s => !s.optional)
      .reduce((n, s) => n + (s.minutes || 0), 0);
    if (HOLIDAY_WEEKS_2027.has(row.weekStart)) assert.ok(planned >= row.goal, row.weekStart);
    else assert.equal(planned, row.goal, row.weekStart);
  }
  assert.equal(effectivePlanFor('2027-02-02', undefined).minutes, 40);
  assert.equal(effectivePlanFor('2027-03-01', undefined).title, 'Upper-body workout + 20 min brisk walk');
  // Moved sessions keep their own minutes: upper on a Tuesday or a flex Wednesday has a 10 min walk in January.
  for (const d of ['2027-01-05', '2027-01-06']) {
    assert.equal(effectivePlanFor(d, { mode: 'upper-body' }).minutes, 10);
    assert.equal(effectivePlanFor(d, { mode: 'upper-body' }).title, 'Upper-body workout + 10 min brisk walk');
  }
  assert.equal(effectivePlanFor('2027-01-04', { mode: 'cardio' }).minutes, 35);
  assert.ok(CARDIO_RAMP_2027.every(s => s.goal <= s.gymWalk * 3 + s.cardioDay * 2));
});

test('2026 progress weeks stop where the 2027 weeks begin, so no week counts twice', () => {
  const rows = programRows2026({}, '2026-11-09');
  assert.equal(rows.length, 7);
  assert.equal(rows.at(-1).weekStart, '2026-12-20');
  assert.equal(yearRows({}, 2027)[0].weekStart, '2026-12-27');
  assert.equal(programRows2026({}, '2027-01-04').length, 0);
});

test('2027 ICS export generates 52 weeks with Mon/Thu/Sat gym+walk and Tue/Sun cardio summaries', () => {
  const ics = makeCalendar({
    startDate: '2027-01-01',
    reminder: { enabled: true, time: '16:00', days: [1, 2, 4, 6, 0] },
    today: '2027-01-01',
  });
  assert.match(ics, new RegExp(`COUNT=${YEAR_WEEKS}`));
  assert.match(ics, /SUMMARY:Gym day: Upper-body workout \+ brisk walk/);
  assert.match(ics, /SUMMARY:Gym day: Lower-body workout \+ brisk walk/);
  assert.match(ics, /SUMMARY:Gym day: Full-body workout \+ brisk walk/);
  assert.match(ics, /SUMMARY:Cardio day: Brisk walk or cycling/);
});

test('split-specific warm-ups and cool-downs have unique art, animations, and backup round-trip', () => {
  for (const key of ['upper-pre', 'upper-post', 'lower-pre', 'lower-post']) {
    assert.ok(ROUTINES[key], `${key} exists`);
    assert.equal(ROUTINES[key].steps.filter(s => s.watch).length, 1, `${key} has one Watch step`);
    for (const step of ROUTINES[key].steps) {
      if (!step.watch) assert.equal(hasArt(step.id), true, `${step.id} has SVG art`);
    }
  }
  for (const id of ['up-cardio', 'up-arms', 'up-rolls', 'up-pull', 'us-walk', 'lp-cardio', 'lp-ankle', 'lp-legs', 'lp-hips', 'lp-squat', 'ls-walk']) {
    assert.equal(hasAnimation(id), true, `${id} animates`);
  }
  const days = [{ date: '2027-01-04', steps: { 'up-watch': true, 'up-rolls': true, 'us-shoulder': true, 'lp-ankle': true, 'ls-calf': true } }];
  const parsed = parseBackup(makeBackup(days, { startDate: '2027-01-01' }, '2027-01-04T00:00:00Z'));
  assert.deepEqual(parsed.days[0].steps, days[0].steps);
});

test('Progress opens on the tab that holds the current week, including weeks that cross a boundary', () => {
  assert.equal(progressPeriodFor('2026-12-26'), '2026');
  // Under Sun–Sat weeks, the midpoint is Wednesday: Mar 31 is Q1 (Apr 4 starts Q2), Jun 30 is Q2 (Jul 4 starts Q3).
  for (const [iso, tab] of [['2026-12-27', 'Q1'], ['2026-12-31', 'Q1'], ['2027-01-01', 'Q1'], ['2027-03-30', 'Q1'], ['2027-04-04', 'Q2'], ['2027-06-30', 'Q2'], ['2027-07-04', 'Q3'], ['2027-12-31', 'Q4']]) {
    assert.equal(progressPeriodFor(iso), tab, iso);
    const rows = quarterRows({}, 2027, Number(tab[1]));
    assert.ok(rows.some(r => r.weekStart === sundayOf(iso)), `${tab} shows the week of ${iso}`);
  }
});

test('weights typed ahead of a set are kept without counting as a logged day', () => {
  const typed = { date: '2026-12-29', gym: gym('leg-press', [set(165, 12, false)]) };
  assert.equal(hasSetRows(typed), true);
  assert.equal(isEmptyDay(typed), true);
  assert.equal(setsDone(typed), 0);
  assert.equal(hasSetRows({ date: 'x', gym: { sets: {} } }), false);
  assert.equal(hasSetRows(undefined), false);
});

test('a saved timer resumes only while it still has time left', () => {
  const now = 1_000_000;
  const timer = { end: now + 40_000, total: 90_000, label: 'Rest · Plank', beep: false };
  assert.deepEqual(parseSavedTimer(JSON.stringify(timer), now), timer);
  assert.equal(parseSavedTimer(JSON.stringify(timer), now + 40_000), null, 'already over');
  assert.equal(parseSavedTimer(JSON.stringify(timer), now - 3_600_000), null, 'clock moved back');
  for (const bad of [null, '', '{', '[]', '{"end":"soon","total":1}']) assert.equal(parseSavedTimer(bad, now), null);
});

test('rest options validate, round-trip through backups and sync, and resolve per-set vs between-exercise rest', () => {
  assert.deepEqual(REST_OPTIONS, [60, 75, 90, 120, 150, 180]);
  assert.deepEqual(EXERCISE_REST_OPTIONS, [0, 60, 90, 120, 180]);

  for (const r of REST_OPTIONS) {
    assert.equal(cleanSettings({ rest: r }).rest, r, `accepts rest=${r}`);
  }
  for (const er of EXERCISE_REST_OPTIONS) {
    assert.equal(cleanSettings({ exerciseRest: er }).exerciseRest, er, `accepts exerciseRest=${er}`);
  }
  for (const bad of [45, 240, -1, '90', null]) {
    assert.equal(cleanSettings({ rest: bad }).rest, undefined, `rejects rest=${String(bad)}`);
    assert.equal(cleanSettings({ exerciseRest: bad }).exerciseRest, undefined, `rejects exerciseRest=${String(bad)}`);
  }

  for (const settings of [
    { startDate: '2027-01-01', rest: 120 },
    { startDate: '2027-01-01', rest: 120, exerciseRest: 180 },
    { startDate: '2027-01-01', rest: 120, exerciseRest: 0 },
  ]) {
    const parsed = parseBackup(makeBackup([], settings, '2027-01-01T00:00:00Z'));
    assert.deepEqual(parsed.settings, settings);

    const normalized = normalizeWorkoutSettings(settings);
    assert.equal(normalized.rest, settings.rest);
    assert.equal(normalized.exerciseRest, settings.exerciseRest);

    const merged = mergeWorkoutChunks(
      {
        days: [],
        settings: normalizeWorkoutSettings({ startDate: '2027-01-01', rest: 90 }),
        ledger: { days: {}, deletedDays: {}, settingsUpdatedAt: 10 },
      },
      [
        {
          chunkId: SETTINGS_CHUNK_ID,
          updatedAt: 20,
          deleted: false,
          data: { v: 1, kind: 'settings', value: normalized, _updatedAt: 20 },
        },
      ],
    );
    assert.equal(merged.settings.rest, settings.rest);
    assert.equal(merged.settings.exerciseRest, settings.exerciseRest);
  }

  assert.equal(restSecondsFor({ rest: 120 }, false), 120);
  assert.equal(restSecondsFor({ rest: 120 }, true), 120);
  assert.equal(restSecondsFor({ rest: 120, exerciseRest: 180 }, false), 120);
  assert.equal(restSecondsFor({ rest: 120, exerciseRest: 180 }, true), 180);
  assert.equal(restSecondsFor({ rest: 120, exerciseRest: 0 }, false), 120);
  assert.equal(restSecondsFor({ rest: 120, exerciseRest: 0 }, true), 0);
});

test('session timing and rest audit round-trip, sanitize invalid entries, and preserve timer audit metadata', () => {
  const t0 = 1_794_000_000_000;
  const day = {
    date: '2027-01-02',
    gym: {
      sets: {
        'leg-press': [
          { weight: 100, value: 12, done: true, at: t0 + 120_000 },
          { weight: 100, value: 12, done: true, at: t0 + 230_000 },
        ],
        'chest-press': [
          { weight: 60, value: 10, done: true, at: t0 + 350_000 },
        ],
      },
      session: {
        startedAt: t0,
        warmUpDoneAt: t0 + 60_000,
        pausedMs: 30_000,
        coolDownDoneAt: t0 + 420_000,
        endedAt: t0 + 450_000,
        rests: [
          {
            id: 'r1',
            kind: 'set',
            from: 'Leg press machine',
            setNumber: 1,
            startedAt: t0 + 120_000,
            endedAt: t0 + 225_000,
            actualSec: 105,
            targetSec: 90,
            status: 'completed',
          },
          {
            id: 'r2',
            kind: 'exercise',
            from: 'Leg press machine',
            setNumber: 2,
            startedAt: t0 + 230_000,
            endedAt: t0 + 310_000,
            actualSec: 80,
            targetSec: 120,
            status: 'skipped',
          },
        ],
      },
    },
    cardio: [{ id: 'c1', type: 'walk', minutes: 10, hr: 112, talk: true, at: t0 + 390_000 }],
  };

  assert.equal(hasSessionData({ date: '2027-01-02', gym: { sets: {}, session: { startedAt: t0 } } }), true);
  assert.equal(isEmptyDay({ date: '2027-01-02', gym: { sets: {}, session: { startedAt: t0 } } }), false);
  assert.equal(hasSessionData({ date: '2027-01-02', gym: { sets: {} } }), false);

  const parsed = parseBackup(makeBackup([day], { startDate: '2027-01-01', rest: 90 }, '2027-01-02T00:00:00Z'));
  assert.deepEqual(parsed.days[0], day);

  // Bad rest audit items are stripped while valid fields stay intact.
  const badParsed = parseBackup(JSON.stringify({
    app: 'workout-tracker',
    days: [{
      date: '2027-01-02',
      gym: {
        sets: {},
        session: {
          startedAt: t0,
          pausedMs: -50,
          rests: [
            { id: 'bad1', kind: 'bogus', from: 'x', startedAt: t0, endedAt: t0 + 1000, actualSec: 1, targetSec: 60, status: 'completed' },
            { id: 'bad2', kind: 'set', from: 'x', startedAt: t0, endedAt: t0 + 1000, actualSec: 1, targetSec: 60, status: 'unknown' },
          ],
        },
      },
    }],
  }));
  assert.deepEqual(badParsed.days[0].gym.session, { startedAt: t0 });

  // Saved timer keeps valid audit metadata across reload.
  const timer = {
    end: t0 + 90_000,
    total: 90_000,
    label: 'Rest · Leg press machine',
    beep: true,
    audit: {
      id: 'r-save',
      date: '2027-01-02',
      kind: 'set',
      from: 'Leg press machine',
      setNumber: 1,
      startedAt: t0,
      targetSec: 90,
    },
  };
  assert.deepEqual(parseSavedTimer(JSON.stringify(timer), t0 + 10_000), timer);
});

test('buildSessionSummary computes elapsed time, avg rests, wall-clock fallback gaps, and formatted summary text', () => {
  const t0 = 1_794_000_000_000;
  const day = {
    date: '2027-01-02',
    gym: {
      sets: {
        'leg-press': [
          { weight: 100, value: 12, done: true, at: t0 + 60_000 },
          { weight: 100, value: 12, done: true, at: t0 + 165_000 },
        ],
        'chest-press': [
          { weight: 60, value: 10, done: true, at: t0 + 285_000 }, // no rest audit -> 120s wall-clock transition
        ],
      },
      session: {
        startedAt: t0,
        pausedMs: 20_000,
        endedAt: t0 + 320_000,
        rests: [
          {
            id: 'r1',
            kind: 'set',
            from: 'Leg press machine',
            setNumber: 1,
            startedAt: t0 + 60_000,
            endedAt: t0 + 165_000,
            actualSec: 105,
            targetSec: 90,
            status: 'completed',
          },
        ],
      },
    },
  };

  const summary = buildSessionSummary(day, id => (id === 'leg-press' ? 'Leg press machine' : id === 'chest-press' ? 'Chest press machine' : id));
  assert.equal(summary.isEnded, true);
  assert.equal(summary.avgSetRestSec, 105);
  assert.equal(summary.avgExerciseRestSec, 120);
  assert.equal(summary.skippedCount, 0);
  assert.equal(sessionElapsedMs(summary, t0 + 999_000, true), 300_000);
  assert.equal(formatDurationSec(105), '1m 45s');
  assert.equal(formatDurationSec(45), '45s');
  assert.equal(formatDurationSec(3720), '1h 02m');
  assert.equal(formatElapsedClock(305_000), '5:05');
  assert.equal(formatRestDelta(105, 90), '+15s');
  assert.equal(formatRestDelta(75, 90), '-15s');
  assert.equal(formatRestDelta(90, 90), 'on target');

  const text = formatSessionSummaryText(summary, '2027-01-02', 300_000);
  assert.match(text, /Session timing \(2027-01-02\)/);
  assert.match(text, /Duration: 5m/);
  assert.match(text, /Avg set rest: 1m 45s/);
  assert.match(text, /Avg transition: 2m/);
  assert.match(text, /Transition · Next exercise/);
  assert.match(text, /Session finished/);
});
