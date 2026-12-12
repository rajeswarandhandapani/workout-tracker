import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_REMINDER, activeGymSplitFor, addDays, cleanSettings, effectiveModeFor, effectivePlanFor, exerciseHistory, isEmptyDay, lastCardio, lastPerformance, makeBackup, makeCalendar, mondayOf, moderateMinutes, nextMonday, parseBackup,
  planDone, programRows, programTotals, programWeek, readyToIncrease, reminderDue, reminderFor, routineIdsForSplit, scheduledModeFor, setCountFor, setsDone, statusOf, weekSummary, withSplitRoutine, dayExerciseIds, suggestNext,
} from '../src/app/domain/logic.ts';
import { ALL_FAMILIES, DAY_MODES, EXTRA_FAMILIES, GYM_SPLITS, SPLIT_EXERCISES, WORKOUT_MODES, lookupMove, customMove, MAX_SETS, EXERCISES, MOVES, ROUTINES, STEP_IDS, TOTAL_SETS, alternatesOf, familyMembers, gifUrl, homeMoveFor, moveById, sameFamily, target, videoUrl } from '../src/app/domain/plan.ts';
import { hasAnimation, hasArt } from '../src/app/domain/art.ts';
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

test('weeks run Monday to Sunday', () => {
  assert.equal(mondayOf('2026-11-09'), '2026-11-09');
  assert.equal(mondayOf('2026-11-15'), '2026-11-09');
  assert.equal(nextMonday('2026-11-08'), '2026-11-09');
  assert.equal(nextMonday('2026-11-09'), '2026-11-09');
  assert.equal(nextMonday('2026-11-10'), '2026-11-16');
});

test('program weeks count from the week of the start date', () => {
  const start = '2026-11-09';
  assert.equal(programWeek('2026-11-09', start), 1);
  assert.equal(programWeek('2026-11-15', start), 1);
  assert.equal(programWeek('2026-11-16', start), 2);
  assert.equal(programWeek('2026-11-08', start), 0);
  assert.equal(programWeek('2027-01-31', start), 12);
  assert.equal(programWeek('2027-02-01', start), 13);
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
  assert.deepEqual(weekSummary(days, '2026-11-09'), { cardio: 150, gym: 1 });
  const rows = programRows(days, '2026-11-11');
  assert.equal(rows.length, 12);
  assert.equal(rows[1].monday, '2026-11-16');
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
