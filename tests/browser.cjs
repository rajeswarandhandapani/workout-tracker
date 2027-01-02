// End-to-end Playwright browser test against production Angular dist/ output. Usage: npm run test:browser
const { chromium } = require('playwright');
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { DIST_ROOT, start } = require('../scripts/serve-dist.cjs');

const PORT = 4183;
const URL = `http://localhost:${PORT}/`;
const SYNC_URL = 'https://sync.rajeswarandhandapani.com';
const OUT = path.join(__dirname, '..', 'test-output');
const WEDNESDAY = new Date('2026-11-11T09:00:00');

const nav = (page, name) => page.locator('nav button', { hasText: name }).click();
const tile = (page, id) => page.locator(`.exercise-tile[data-exercise="${id}"]`);
const exercise = (page, id) => page.locator(`.exercise[data-exercise="${id}"]`);
const openExercise = async (page, id) => {
  await tile(page, id).click();
  await exercise(page, id).waitFor({ state: 'visible' });
};
const closeExercise = async page => {
  const btn = page.getByRole('button', { name: 'Close exercise' });
  if (await btn.isVisible()) {
    await btn.click();
    await page.locator('[data-testid="exercise-modal"]').waitFor({ state: 'hidden' });
  }
};
const tick = (page, id, n) => exercise(page, id).locator('.tick').nth(n);
const weight = (page, id, n) => exercise(page, id).locator('.set:not(.head)').nth(n).locator('input').first();
const prevDay = page => page.getByRole('button', { name: 'Previous day' }).click();
const nextDay = page => page.getByRole('button', { name: 'Next day' }).click();
const allOpen = async (page, label) => {
  const sections = await page.locator('wt-today-page details').evaluateAll(els => els.map(e => e.open));
  assert.ok(sections.length > 0 && sections.every(Boolean), `${label}: every section is open`);
};
const modeBtn = (page, mode) => page.locator(`[data-testid="mode-switcher"] [data-mode="${mode}"]`);
const setMode = async (page, mode) => {
  await modeBtn(page, mode).click();
  await page.locator(`[data-testid="mode-switcher"] [data-mode="${mode}"][aria-pressed="true"]`).waitFor();
};
const checkMode = async (page, mode) =>
  assert.equal(await modeBtn(page, mode).getAttribute('aria-pressed'), 'true', `${mode} is the chosen type`);
const testId = (page, id) => page.locator(`[data-testid="${id}"]`);

async function waitText(loc, expected) {
  await loc.filter({ hasText: expected }).waitFor();
  assert.equal((await loc.textContent()).trim(), expected);
}

async function noOverflow(page, label) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(wide <= 0, `${label} overflows sideways by ${wide}px`);
}

async function setupMockCloudSync(ctx) {
  const mockChunks = new Map();
  const putLog = [];
  let deleteCalls = 0;
  let serverSeq = 1000;

  await ctx.route(`${SYNC_URL}/**`, async route => {
    const req = route.request();
    const url = req.url();
    const method = req.method();

    if (url.endsWith('/auth/login') && method === 'POST') {
      const body = req.postDataJSON();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          token: 'mock-jwt',
          userId: body.userId,
          expiresAt: Math.max(Date.now(), WEDNESDAY.getTime()) + 90 * 86400_000,
        }),
      });
    }

    if (url.includes('/sync/workout-tracker/chunks') && method === 'GET') {
      const parsed = new globalThis.URL(url);
      const since = Number(parsed.searchParams.get('since') || '0');
      const rows = [];
      for (const c of mockChunks.values()) {
        if (c.updatedAt > since) rows.push(c);
      }
      rows.sort((a, b) => a.updatedAt - b.updatedAt);
      const cursor = rows.length ? rows[rows.length - 1].updatedAt : since;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          appId: 'workout-tracker',
          serverTime: ++serverSeq,
          cursor,
          chunks: rows,
        }),
      });
    }

    if (url.endsWith('/sync/workout-tracker/chunks') && method === 'PUT') {
      const body = req.postDataJSON();
      const seq = ++serverSeq;
      for (const item of body.chunks) {
        mockChunks.set(item.chunkId, {
          chunkId: item.chunkId,
          payload: item.payload,
          encrypted: Boolean(item.encrypted),
          updatedAt: seq,
          deleted: Boolean(item.deleted),
        });
      }
      putLog.push(body.chunks);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          appId: 'workout-tracker',
          serverTime: seq,
          saved: body.chunks.length,
        }),
      });
    }

    if (url.endsWith('/sync/workout-tracker') && method === 'DELETE') {
      deleteCalls += 1;
      mockChunks.clear();
      return route.fulfill({ status: 200, body: '{"appId":"workout-tracker","deleted":true}' });
    }

    return route.fulfill({ status: 404, body: '{"error":"Not found"}' });
  });

  return { mockChunks, putLog, getDeleteCalls: () => deleteCalls };
}

async function signIn(pg, userId = 'alex', password = 'test-pass') {
  const gate = pg.locator('[data-testid="auth-gate"]');
  await gate.waitFor();
  await gate.getByLabel('User ID').fill(userId);
  await gate.getByLabel('Password').fill(password);
  await gate.locator('kit-cloud-sync-card button[type="submit"]').click();
  await gate.waitFor({ state: 'detached', timeout: 10000 });
}

(async () => {
  assert.ok(fs.existsSync(path.join(DIST_ROOT, 'index.html')), 'dist index.html missing — run npm run build first');
  assert.ok(fs.existsSync(path.join(DIST_ROOT, 'ngsw-worker.js')), 'ngsw-worker.js missing from dist');
  assert.ok(fs.existsSync(path.join(DIST_ROOT, 'ngsw.json')), 'ngsw.json missing from dist');

  fs.mkdirSync(OUT, { recursive: true });
  const server = await start(PORT);
  const browser = await chromium.launch()
    .catch(() => chromium.launch({ channel: 'chrome' }))
    .catch(() => chromium.launch({ channel: 'msedge' }));
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const cloud = await setupMockCloudSync(context);
  const page = await context.newPage();
  const errors = [];
  const external = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  context.on('request', r => { if (!r.url().startsWith(URL) && !r.url().startsWith(SYNC_URL) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) external.push(r.url()); });
  await page.clock.install({ time: WEDNESDAY });

  // Auth gate hides nav until signed in; signing in reveals the workspace.
  await page.goto(URL);
  await page.locator('[data-testid="auth-gate"]').waitFor();
  assert.equal(await page.locator('nav').count(), 0, 'nav hidden before sign in');
  await signIn(page);

  // First run asks for a start date and offers next Monday.
  await page.getByRole('heading', { name: 'Start your 12 weeks' }).waitFor();
  assert.equal(await page.locator('input[type=date]').inputValue(), '2026-11-16');
  await page.locator('input[type=date]').fill('2026-11-09');
  await page.getByRole('button', { name: 'Start the plan' }).click();

  // Wednesday is a gym day in week 1 with all six exercises rendered as square tiles.
  await page.getByRole('heading', { name: 'Today, Nov 11' }).waitFor();
  assert.ok(await page.getByText('Week 1 of 12').isVisible());
  assert.equal(await page.locator('.exercise-tile').count(), 6);
  assert.deepEqual(
    await page.locator('.exercise-tile').evaluateAll(els => els.map(e => e.getAttribute('data-exercise'))),
    ['chest-press', 'leg-press', 'lat-pulldown', 'leg-curl', 'seated-row', 'plank'],
  );
  assert.equal(await page.locator('.exercise-tile .tile-art svg').count(), 6);
  await waitText(tile(page, 'leg-press').locator('[data-testid="tile-plan"]'), '2 × 10–12');
  await waitText(tile(page, 'leg-press').locator('[data-testid="tile-progress"]'), '0/2');
  await waitText(testId(page, 'set-count'), '0 of 12 sets');
  assert.ok(await page.getByRole('button', { name: 'Next day' }).isDisabled(), 'future days cannot be logged');
  await noOverflow(page, 'Today');

  // One-tap home workout swaps every machine slot to a zero-equipment bodyweight move and can switch back cleanly.
  await testId(page, 'home-workout-btn').click();
  await page.locator('#toast', { hasText: 'home bodyweight swaps' }).waitFor();
  assert.deepEqual(
    await page.locator('.exercise-tile .tile-name').allTextContents(),
    ['Push-up', 'Bodyweight squat', 'Floor lat pulldown', 'Towel slider leg curl', 'Prone floor row', 'Plank'],
  );
  await noOverflow(page, 'Today in home mode');
  await openExercise(page, 'chest-press');
  await waitText(exercise(page, 'chest-press').locator('h3'), 'Push-up');
  assert.equal(await exercise(page, 'chest-press').locator('.set:not(.head)').first().locator('input').count(), 1, 'push-up needs no weight input');
  await exercise(page, 'chest-press').getByRole('button', { name: 'Swap Push-up' }).click();
  await exercise(page, 'chest-press').getByRole('button', { name: /Incline push-up \(manual · home\)/ }).click();
  await waitText(exercise(page, 'chest-press').locator('h3'), 'Incline push-up');
  await closeExercise(page);
  await testId(page, 'gym-workout-btn').click();
  await page.locator('#toast', { hasText: 'planned gym exercises' }).waitFor();
  assert.deepEqual(
    await page.locator('.exercise-tile .tile-name').allTextContents(),
    ['Chest press machine', 'Leg press machine', 'Lat pulldown machine', 'Seated leg curl machine', 'Seated row machine', 'Plank'],
  );

  // Per-day mode switcher: switch between Upper body, Lower body, Cardio (with reload persistence), and back to Full body.
  await checkMode(page, 'full-body');
  assert.equal(await testId(page, 'plan-caption').count(), 0);

  await setMode(page, 'upper-body');
  await waitText(testId(page, 'plan-title'), 'Upper-body workout');
  await checkMode(page, 'upper-body');
  await waitText(testId(page, 'plan-caption'), 'Switched from full body');
  assert.deepEqual(
    await page.locator('.exercise-tile').evaluateAll(els => els.map(e => e.getAttribute('data-exercise'))),
    ['chest-press', 'lat-pulldown', 'seated-row', 'shoulder-press', 'plank'],
  );
  await waitText(testId(page, 'set-count'), '0 of 10 sets');
  await testId(page, 'home-workout-btn').click();
  await page.locator('#toast', { hasText: 'home bodyweight swaps' }).waitFor();
  assert.deepEqual(
    await page.locator('.exercise-tile .tile-name').allTextContents(),
    ['Push-up', 'Floor lat pulldown', 'Prone floor row', 'Pike push-up', 'Plank'],
  );
  await testId(page, 'gym-workout-btn').click();
  await page.locator('#toast', { hasText: 'planned gym exercises' }).waitFor();
  await noOverflow(page, 'Today in upper-body mode');

  await setMode(page, 'lower-body');
  await waitText(testId(page, 'plan-title'), 'Lower-body workout');
  await checkMode(page, 'lower-body');
  assert.deepEqual(
    await page.locator('.exercise-tile').evaluateAll(els => els.map(e => e.getAttribute('data-exercise'))),
    ['leg-press', 'leg-curl', 'back-extension', 'leg-press-calf', 'plank'],
  );
  await waitText(testId(page, 'set-count'), '0 of 10 sets');

  await setMode(page, 'cardio');
  await waitText(testId(page, 'plan-title'), 'Brisk walk or cycling');
  await checkMode(page, 'cardio');
  await page.waitForFunction(() => document.querySelectorAll('.exercise-tile').length === 0);
  assert.ok(await page.getByRole('button', { name: 'Log cardio', exact: true }).isVisible());
  assert.equal(await page.locator('[data-routine="cardio-pre"]').count(), 1);
  assert.equal(await page.locator('[data-routine="cardio-post"]').count(), 1);
  await page.reload();
  await page.getByRole('heading', { name: 'Today, Nov 11' }).waitFor();
  await waitText(testId(page, 'plan-title'), 'Brisk walk or cycling');
  await checkMode(page, 'cardio');
  assert.equal(await page.locator('.exercise-tile').count(), 0);

  await setMode(page, 'full-body');
  assert.equal(await testId(page, 'plan-caption').count(), 0);
  await checkMode(page, 'full-body');
  await page.waitForFunction(() => document.querySelectorAll('.exercise-tile').length === 6);

  // Opening a tile opens the modal with prev/next navigation, drawings, muscle diagrams, and animation controls.
  await openExercise(page, 'chest-press');
  await waitText(testId(page, 'modal-position'), '1 / 6');
  assert.ok(await page.getByRole('button', { name: 'Previous exercise' }).isDisabled());
  await page.getByRole('button', { name: 'Next exercise' }).click();
  await exercise(page, 'leg-press').waitFor({ state: 'visible' });
  await waitText(testId(page, 'modal-position'), '2 / 6');
  await noOverflow(page, 'Today with exercise modal open');
  assert.equal(await exercise(page, 'leg-press').locator('.art-thumb').count(), 1);
  assert.equal(await exercise(page, 'leg-press').locator('.muscle-map').count(), 1);
  const legArt = exercise(page, 'leg-press').getByRole('img', { name: 'Leg press machine: animated demonstration' });
  const artLabel = legArt.locator('.art-label');
  const artShape = () => exercise(page, 'leg-press').locator('.art-anim').evaluate(e => e.innerHTML);
  assert.equal(await legArt.isVisible(), false);
  await page.getByRole('button', { name: 'Show how to do Leg press machine' }).click();
  await legArt.waitFor({ state: 'visible' });
  await noOverflow(page, 'Today with a drawing open');
  const firstFrame = await artShape();
  await page.clock.runFor(450);
  await waitText(artLabel, 'Push out');
  assert.notEqual(await artShape(), firstFrame, 'the drawing moves');
  await page.clock.runFor(650);
  await waitText(artLabel, 'Pause');
  await page.clock.runFor(500);
  await waitText(artLabel, 'Lower with control');
  await page.getByRole('button', { name: 'Pause Leg press machine demonstration' }).click();
  await page.getByRole('button', { name: 'Play Leg press machine demonstration' }).waitFor();
  const paused = await artShape();
  await page.clock.runFor(500);
  assert.equal(await artShape(), paused, 'pause holds the drawing still');
  await page.getByRole('button', { name: 'Play Leg press machine demonstration' }).click();
  await page.getByRole('button', { name: 'Pause Leg press machine demonstration' }).waitFor();
  await page.clock.runFor(300);
  assert.notEqual(await artShape(), paused, 'play carries on');
  await page.getByRole('button', { name: 'Show how to do Leg press machine' }).click();
  await legArt.waitFor({ state: 'hidden' });
  const closed = await artShape();
  await page.clock.runFor(500);
  assert.equal(await artShape(), closed, 'closing stops the animation');

  // External video and animated GIF links are present without making background requests.
  const legVideo = exercise(page, 'leg-press').getByRole('link', { name: 'Watch Leg press machine video' }).first();
  const legGif = exercise(page, 'leg-press').getByRole('link', { name: 'View Leg press machine animated GIF' }).first();
  assert.equal(await legVideo.getAttribute('target'), '_blank');
  assert.equal(await legVideo.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await legVideo.getAttribute('href'), /^https:\/\/www\.youtube\.com\/results\?/);
  assert.equal(await legGif.getAttribute('target'), '_blank');
  assert.equal(await legGif.getAttribute('rel'), 'noopener noreferrer');
  assert.match(await legGif.getAttribute('href'), /^https:\/\/www\.google\.com\/search\?tbm=isch&tbs=itp:animated/);

  // Escape closes the modal; Plank shows a still hold diagram.
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="exercise-modal"]').waitFor({ state: 'hidden' });
  await openExercise(page, 'plank');
  await exercise(page, 'plank').getByRole('button', { name: 'Show how to do Plank' }).click();
  await exercise(page, 'plank').getByRole('img', { name: 'Plank: position to hold' }).waitFor({ state: 'visible' });
  await exercise(page, 'plank').getByRole('button', { name: 'Show how to do Plank' }).click();
  await closeExercise(page);

  // Monday: a set needs a weight, then the rest timer runs on top of the modal.
  await prevDay(page);
  await prevDay(page);
  await page.getByRole('heading', { name: 'Monday, November 9' }).waitFor();
  await openExercise(page, 'leg-press');
  await tick(page, 'leg-press', 0).click();
  await page.locator('#toast', { hasText: 'Enter the weight' }).waitFor();
  assert.equal(await tick(page, 'leg-press', 0).getAttribute('aria-pressed'), 'false');

  await weight(page, 'leg-press', 0).fill('60');
  assert.equal(await weight(page, 'leg-press', 1).inputValue(), '60', 'weight carries to the next set');
  await exercise(page, 'leg-press').locator('.set:not(.head)').nth(0).locator('input').nth(1).fill('12');
  await exercise(page, 'leg-press').locator('.set:not(.head)').nth(1).locator('input').nth(1).fill('12');
  await tick(page, 'leg-press', 0).click();
  await waitText(testId(page, 'set-count'), '1 of 12 sets');
  await waitText(testId(page, 'week-gym'), '1 of 3 visits');
  await page.locator('#rest').waitFor();
  await waitText(page.locator('#rest-label'), 'Rest · Leg press machine');
  await waitText(page.locator('#rest-time'), '1:30');
  await page.getByRole('button', { name: '15 seconds less' }).click();
  await waitText(page.locator('#rest-time'), '1:15');
  await page.clock.fastForward(76000);
  await page.locator('#rest').waitFor({ state: 'hidden' });

  await tick(page, 'leg-press', 1).click();
  await page.locator('#rest').waitFor();
  await waitText(page.locator('#rest-label'), 'Rest · Next exercise');
  await waitText(page.locator('#rest-time'), '1:30');
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.locator('#rest').waitFor({ state: 'hidden' });
  assert.ok(await exercise(page, 'leg-press').evaluate(e => e.classList.contains('complete')));
  await closeExercise(page);
  assert.ok(await tile(page, 'leg-press').evaluate(e => e.classList.contains('complete')));
  await waitText(tile(page, 'leg-press').locator('[data-testid="tile-progress"]'), '✓ 2/2');
  await waitText(tile(page, 'leg-press').locator('[data-testid="tile-badge"]'), '60 lb');
  assert.ok(await testId(page, 'rate-effort-hint').isVisible());

  // Plank can swap within Core stability (including rep-based moves like Dead bug) and swap back.
  await openExercise(page, 'plank');
  await exercise(page, 'plank').getByRole('button', { name: 'Swap Plank' }).click();
  await exercise(page, 'plank').getByRole('button', { name: /Dead bug/ }).click();
  await waitText(exercise(page, 'plank').locator('h3'), 'Dead bug');
  await waitText(exercise(page, 'plank').locator('.target'), '2 × 8–10');
  assert.equal(await exercise(page, 'plank').locator('.set-timer').count(), 0, 'rep-based swap has no hold timer');
  await exercise(page, 'plank').getByRole('button', { name: 'Swap Dead bug' }).click();
  await exercise(page, 'plank').getByRole('button', { name: /Plank \(planned\)/ }).click();
  await waitText(exercise(page, 'plank').locator('h3'), 'Plank');

  // Plank has no weight, is saved in seconds, and offers an inline hold timer.
  await exercise(page, 'plank').getByRole('button', { name: 'Start timer for Plank set 1' }).click();
  await page.locator('#rest').waitFor();
  await waitText(page.locator('#rest-label'), 'Plank (set 1)');
  await waitText(page.locator('#rest-time'), '0:20');
  await page.getByRole('button', { name: 'Skip' }).click();
  await tick(page, 'plank', 0).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await waitText(testId(page, 'set-count'), '3 of 12 sets');
  await closeExercise(page);
  assert.ok(await tile(page, 'plank').evaluate(e => e.classList.contains('in-progress')));
  await waitText(tile(page, 'plank').locator('[data-testid="tile-progress"]'), '1/2');

  // Machine taken: swap to an alternate, which starts with an empty weight.
  await openExercise(page, 'seated-row');
  await exercise(page, 'seated-row').getByRole('button', { name: 'Swap Seated row machine' }).click();
  await exercise(page, 'seated-row').getByRole('button', { name: /Single-arm dumbbell row/ }).click();
  await waitText(exercise(page, 'seated-row').locator('h3'), 'Single-arm dumbbell row');
  assert.ok(await exercise(page, 'seated-row').getByText('Instead of Seated row machine').isVisible());
  assert.equal(await weight(page, 'seated-row', 0).inputValue(), '');
  await weight(page, 'seated-row', 0).fill('30');
  await tick(page, 'seated-row', 0).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await waitText(testId(page, 'set-count'), '4 of 12 sets');

  // Can't swap away with sets already ticked, so those numbers stay with the right movement.
  await exercise(page, 'seated-row').getByRole('button', { name: 'Swap Single-arm dumbbell row' }).click();
  await exercise(page, 'seated-row').getByRole('button', { name: /Seated row machine \(planned\)/ }).click();
  await page.locator('#toast', { hasText: 'Untick the sets' }).waitFor();
  await waitText(exercise(page, 'seated-row').locator('h3'), 'Single-arm dumbbell row');
  await closeExercise(page);
  await waitText(tile(page, 'seated-row').locator('.tile-name'), 'Single-arm dumbbell row');

  // A swap with nothing ticked goes back to the planned machine.
  await openExercise(page, 'lat-pulldown');
  await exercise(page, 'lat-pulldown').getByRole('button', { name: 'Swap Lat pulldown machine' }).click();
  await exercise(page, 'lat-pulldown').getByRole('button', { name: /Band pulldown/ }).click();
  await waitText(exercise(page, 'lat-pulldown').locator('h3'), 'Band pulldown');
  assert.equal(await exercise(page, 'lat-pulldown').locator('.set:not(.head)').first().locator('input').count(), 1, 'a band has no weight box');
  await exercise(page, 'lat-pulldown').getByRole('button', { name: 'Swap Band pulldown' }).click();
  await exercise(page, 'lat-pulldown').getByRole('button', { name: /Lat pulldown machine \(planned\)/ }).click();
  await waitText(exercise(page, 'lat-pulldown').locator('h3'), 'Lat pulldown machine');
  await closeExercise(page);

  // Swapping with "Every workout" updates the default slot in-place and supports Undo.
  await openExercise(page, 'chest-press');
  await exercise(page, 'chest-press').getByRole('button', { name: 'Swap Chest press machine' }).click();
  await exercise(page, 'chest-press').getByRole('button', { name: 'Every workout' }).click();
  await exercise(page, 'chest-press').getByRole('button', { name: /Dumbbell bench press/ }).click();
  await waitText(exercise(page, 'db-bench').locator('h3'), 'Dumbbell bench press');
  await page.locator('#toast', { hasText: 'set for every workout' }).waitFor();
  await page.getByRole('button', { name: 'Undo' }).click();
  await waitText(exercise(page, 'chest-press').locator('h3'), 'Chest press machine');

  // A third set: added, carrying the weight down, and counted.
  const setRows = id => exercise(page, id).locator('.set:not(.head)');
  assert.equal(await exercise(page, 'chest-press').getByRole('button', { name: /^Remove last set/ }).count(), 0, 'nothing extra to remove yet');
  await weight(page, 'chest-press', 0).fill('40');
  await exercise(page, 'chest-press').getByRole('button', { name: 'Add set to Chest press machine' }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-exercise="chest-press"] .set:not(.head)').length === 3);
  assert.equal(await weight(page, 'chest-press', 2).inputValue(), '40');
  await waitText(testId(page, 'set-count'), '4 of 13 sets');
  for (const n of [0, 1, 2]) {
    await tick(page, 'chest-press', n).click();
    await page.getByRole('button', { name: 'Skip' }).click();
  }
  await waitText(testId(page, 'set-count'), '7 of 13 sets');
  assert.ok(await exercise(page, 'chest-press').evaluate(e => e.classList.contains('complete')));

  // Rating is offered only once every set is ticked, and answers straight away.
  const nextHint = exercise(page, 'chest-press').locator('[data-testid="next-time"]');
  await exercise(page, 'chest-press').getByRole('button', { name: 'Chest press machine felt: Form slipped' }).click();
  await waitText(nextHint, 'Next time: Drop to 35 lb and keep every rep controlled.');
  await exercise(page, 'chest-press').getByRole('button', { name: 'Chest press machine felt: Good' }).click();
  await waitText(nextHint, 'Next time: Stay at 40 lb and aim for 11 reps.');
  assert.equal(await exercise(page, 'chest-press').locator('[data-effort="good"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await exercise(page, 'chest-press').locator('[data-effort="max"]').getAttribute('aria-pressed'), 'false');
  await exercise(page, 'chest-press').getByRole('button', { name: /^Remove last set/ }).click();
  await page.locator('#toast', { hasText: 'Untick the last set' }).waitFor();
  assert.equal(await setRows('chest-press').count(), 3, 'a ticked set is not removed');
  await closeExercise(page);
  await waitText(tile(page, 'chest-press').locator('[data-testid="tile-progress"]'), '✓ 3/3');

  // An added set that isn't wanted can be taken away again.
  await openExercise(page, 'seated-row');
  assert.equal(await exercise(page, 'seated-row').locator('.effort').isVisible(), false);
  await exercise(page, 'seated-row').getByRole('button', { name: /^Add set to/ }).click();
  await waitText(testId(page, 'set-count'), '7 of 14 sets');
  await exercise(page, 'seated-row').getByRole('button', { name: /^Remove last set/ }).click();
  await page.waitForFunction(() => document.querySelectorAll('.exercise[data-exercise="seated-row"] .set:not(.head)').length === 2);
  await waitText(testId(page, 'set-count'), '7 of 13 sets');
  await closeExercise(page);

  // Warm-up, Apple Watch reminder and a timed stretch.
  const pre = page.locator('[data-routine="gym-pre"]');
  const post = page.locator('[data-routine="gym-post"]');
  assert.ok(await pre.getByText('Choose Traditional Strength Training').isVisible());
  await pre.getByRole('checkbox', { name: 'Start Apple Watch workout' }).check();
  await waitText(testId(page, 'gym-pre-count'), '1 of 6');
  await post.getByRole('button', { name: /timer for Standing quad stretch/ }).click();
  await page.locator('#rest').waitFor();
  await waitText(page.locator('#rest-label'), 'Standing quad stretch');
  await waitText(page.locator('#rest-time'), '0:30');
  await page.getByRole('button', { name: 'Skip' }).click();
  for (const box of await post.getByRole('checkbox').all()) await box.check();
  await waitText(testId(page, 'gym-post-count'), '7 of 7');
  await allOpen(page, 'a finished cool-down');

  // Saved across a reload.
  await page.reload();
  await page.getByRole('heading', { name: 'Today, Nov 11' }).waitFor();
  await prevDay(page);
  await prevDay(page);
  await waitText(testId(page, 'set-count'), '7 of 13 sets');
  await waitText(tile(page, 'seated-row').locator('.tile-name'), 'Single-arm dumbbell row');
  await openExercise(page, 'leg-press');
  assert.equal(await tick(page, 'leg-press', 0).getAttribute('aria-pressed'), 'true');
  await closeExercise(page);
  await openExercise(page, 'chest-press');
  assert.equal(await tick(page, 'chest-press', 2).getAttribute('aria-pressed'), 'true', 'the third set is saved');
  assert.equal(await exercise(page, 'chest-press').locator('[data-effort="good"]').getAttribute('aria-pressed'), 'true', 'the rating is saved');
  await closeExercise(page);
  await waitText(testId(page, 'gym-pre-count'), '1 of 6');
  await waitText(testId(page, 'gym-post-count'), '7 of 7');

  // Tuesday: cardio, with an impossible entry refused first.
  await nextDay(page);
  await page.getByRole('heading', { name: 'Tuesday, November 10' }).waitFor();
  const minutes = page.getByRole('spinbutton', { name: 'Minutes' });
  assert.equal(await minutes.inputValue(), '20');
  await page.getByRole('button', { name: '5 minutes more' }).click();
  await page.waitForFunction(() => document.querySelector('input[aria-label="Minutes"]')?.value === '25');
  assert.equal(await minutes.inputValue(), '25');
  await page.getByRole('spinbutton', { name: 'Average heart rate' }).fill('500');
  await page.getByRole('button', { name: 'Log cardio', exact: true }).click();
  await page.locator('#toast', { hasText: /heart rate/ }).waitFor();
  await page.getByRole('spinbutton', { name: 'Average heart rate' }).fill('112');
  await page.getByRole('button', { name: 'Log cardio', exact: true }).click();
  await page.getByText('25 min, 112 bpm').waitFor();
  await waitText(testId(page, 'week-cardio'), '25 of 150 min');

  // Remove and undo.
  await page.getByRole('button', { name: 'Remove Brisk walk' }).click();
  await waitText(testId(page, 'week-cardio'), '0 of 150 min');
  await page.getByRole('button', { name: 'Undo' }).click();
  await waitText(testId(page, 'week-cardio'), '25 of 150 min');

  // Adding a gym workout on a cardio day keeps one warm-up and one cool-down, and can be hidden again.
  await page.getByRole('button', { name: 'Add gym workout' }).click();
  await page.waitForFunction(() => document.querySelectorAll('details.routine').length === 2);
  await page.getByRole('button', { name: 'Hide gym workout' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.exercise-tile').length === 0);

  // Wednesday: last session's numbers are pre-filled, with tile badges and a nudge at the top of the range.
  await nextDay(page);
  await page.getByRole('heading', { name: 'Today, Nov 11' }).waitFor();
  await waitText(tile(page, 'leg-press').locator('[data-testid="tile-badge"]'), '60 lb');
  await waitText(tile(page, 'chest-press').locator('[data-testid="tile-badge"]'), '40 lb');
  await page.screenshot({ path: path.join(OUT, 'today.png'), fullPage: true });
  await openExercise(page, 'leg-press');
  await page.screenshot({ path: path.join(OUT, 'today-modal.png') });
  assert.equal(await weight(page, 'leg-press', 0).inputValue(), '60');
  assert.ok(await exercise(page, 'leg-press').getByText('Last, Nov 9: 60 lb × 12, 60 lb × 12').isVisible());
  assert.ok(await exercise(page, 'leg-press').getByText('try a small increase').isVisible());
  await exercise(page, 'leg-press').getByRole('button', { name: 'Try 65 lb' }).click();
  await page.waitForFunction(() => document.querySelector('.exercise[data-exercise="leg-press"] .set:not(.head) input')?.value === '65');
  assert.equal(await weight(page, 'leg-press', 0).inputValue(), '65');
  assert.equal(await exercise(page, 'leg-press').locator('.set:not(.head)').nth(0).locator('input').nth(1).inputValue(), '10');
  await weight(page, 'leg-press', 0).fill('60');
  await exercise(page, 'leg-press').locator('.set:not(.head)').nth(0).locator('input').nth(1).fill('12');
  await exercise(page, 'leg-press').locator('.set:not(.head)').nth(1).locator('input').nth(1).fill('12');
  assert.equal(await exercise(page, 'leg-press').locator('[data-testid="suggestion"]').count(), 0, 'no rating, no suggestion');
  await closeExercise(page);

  await openExercise(page, 'chest-press');
  await waitText(exercise(page, 'chest-press').locator('[data-testid="suggestion"]'), 'Suggested: Stay at 40 lb and aim for 11 reps.');
  assert.equal(await setRows('chest-press').first().locator('input').nth(1).inputValue(), '11', 'the suggestion fills in the reps');
  assert.equal(await setRows('chest-press').count(), 3, 'three sets carry to the next session');
  assert.equal(await weight(page, 'chest-press', 2).inputValue(), '40');
  await waitText(testId(page, 'set-count'), '0 of 13 sets');
  await exercise(page, 'chest-press').getByRole('button', { name: /^Remove last set/ }).click();
  await page.waitForFunction(() => document.querySelectorAll('.exercise[data-exercise="chest-press"] .set:not(.head)').length === 2);
  await waitText(testId(page, 'set-count'), '0 of 12 sets');
  await closeExercise(page);

  await openExercise(page, 'seated-row');
  await waitText(exercise(page, 'seated-row').locator('h3'), 'Seated row machine');
  assert.equal(await weight(page, 'seated-row', 0).inputValue(), '', 'dumbbell weights do not pre-fill the machine');
  await closeExercise(page);

  // Remove an exercise for today only, and undo it.
  const tiles = page.locator('.exercise-tile');
  await openExercise(page, 'plank');
  await exercise(page, 'plank').getByRole('button', { name: 'Remove Plank' }).click();
  await exercise(page, 'plank').getByRole('button', { name: 'Today only' }).click();
  await page.locator('[data-testid="exercise-modal"]').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelectorAll('.exercise-tile').length === 5);
  await waitText(testId(page, 'set-count'), '0 of 10 sets');
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.exercise-tile').length === 6);
  await openExercise(page, 'plank');
  await exercise(page, 'plank').getByRole('button', { name: 'Remove Plank' }).click();
  await exercise(page, 'plank').getByRole('button', { name: 'Today only' }).click();
  await page.locator('[data-testid="exercise-modal"]').waitFor({ state: 'hidden' });

  // Other days keep it, and a logged exercise can't be removed by accident.
  await prevDay(page);
  await prevDay(page);
  await page.getByRole('heading', { name: 'Monday, November 9' }).waitFor();
  await openExercise(page, 'plank');
  assert.equal(await tick(page, 'plank', 0).getAttribute('aria-pressed'), 'true');
  await closeExercise(page);
  await openExercise(page, 'leg-press');
  await exercise(page, 'leg-press').getByRole('button', { name: 'Remove Leg press machine' }).click();
  await page.locator('#toast', { hasText: 'Untick this exercise' }).waitFor();
  assert.equal(await exercise(page, 'leg-press').getByRole('button', { name: 'Every workout' }).isVisible(), false);
  await closeExercise(page);
  await page.getByRole('button', { name: 'Back to today' }).click();
  await page.getByRole('heading', { name: 'Today, Nov 11' }).waitFor();

  // Remove from every workout, then add it back for today only.
  await openExercise(page, 'lat-pulldown');
  await exercise(page, 'lat-pulldown').getByRole('button', { name: 'Remove Lat pulldown machine' }).click();
  await exercise(page, 'lat-pulldown').getByRole('button', { name: 'Every workout' }).click();
  await page.locator('[data-testid="exercise-modal"]').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelectorAll('.exercise-tile').length === 4);
  await waitText(testId(page, 'set-count'), '0 of 8 sets');
  const addPanel = async () => page.getByRole('button', { name: 'Add exercise' }).click();
  await addPanel();
  await page.getByRole('combobox', { name: 'Add to' }).selectOption('today');
  await page.getByRole('combobox', { name: 'Exercise to add' }).selectOption('lat-pulldown');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.exercise-tile').length === 5);
  await waitText(testId(page, 'set-count'), '0 of 10 sets');

  // Create an exercise that joins every workout.
  await addPanel();
  await page.getByRole('button', { name: 'Create and add' }).click();
  await page.locator('#toast', { hasText: 'Enter a name' }).waitFor();
  await page.getByRole('textbox', { name: 'New exercise name' }).fill('leg press machine');
  await page.getByRole('button', { name: 'Create and add' }).click();
  await page.locator('#toast', { hasText: 'already exists' }).waitFor();
  await page.getByRole('textbox', { name: 'New exercise name' }).fill('Cable crunch');
  await page.getByRole('combobox', { name: 'New exercise type' }).selectOption('reps');
  await page.getByRole('button', { name: 'Create and add' }).click();
  const crunchTile = page.locator('.exercise-tile', { hasText: 'Cable crunch' });
  await crunchTile.waitFor();
  await crunchTile.click();
  const crunch = page.locator('.exercise', { hasText: 'Cable crunch' });
  await crunch.waitFor();
  assert.equal(await crunch.locator('.set:not(.head)').first().locator('input').count(), 1, 'reps only, no weight box');
  assert.equal(await crunch.locator('.art-thumb.art-placeholder').count(), 1, 'a created exercise gets a placeholder drawing');
  await closeExercise(page);
  assert.equal(await tiles.count(), 6);

  // A mistaken exercise can be deleted while it has no history.
  await addPanel();
  await page.getByRole('combobox', { name: 'Add to' }).selectOption('today');
  await page.getByRole('textbox', { name: 'New exercise name' }).fill('Temp move');
  await page.getByRole('button', { name: 'Create and add' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.exercise-tile').length === 7);
  await nav(page, 'Settings');
  await page.getByRole('button', { name: 'Delete Temp move' }).click();
  await nav(page, 'Today');
  await page.getByRole('heading', { name: 'Today, Nov 11' }).waitFor();
  assert.equal(await tiles.count(), 6);

  // All of that survives a reload.
  await page.reload();
  await page.getByRole('heading', { name: 'Today, Nov 11' }).waitFor();
  assert.equal(await tiles.count(), 6);
  assert.equal(await tile(page, 'plank').count(), 0);
  assert.equal(await crunchTile.count(), 1);

  // Text in a note is only ever text, and saves on input.
  const note = page.getByRole('textbox', { name: 'Note for this day' });
  await note.fill('<img src=x onerror="window.__xss=1">');
  await waitText(testId(page, 'note-status'), 'Saved');
  await note.blur();

  // Progress shows the same numbers.
  await nav(page, 'Progress');
  await waitText(testId(page, 'total-gym'), '1 of 21');
  await waitText(testId(page, 'total-cardio'), '25');
  assert.equal(await page.locator('.calendar .cell').count(), 49);
  assert.equal(await page.locator('.calendar [data-date="2026-11-09"]').getAttribute('data-s'), 'gym');
  assert.equal(await page.locator('.calendar [data-date="2026-11-10"]').getAttribute('data-s'), 'cardio');
  assert.ok(await page.locator('.calendar [data-date="2026-11-12"]').isDisabled());
  await page.locator('.bar-cardio').first().waitFor();
  assert.equal(await page.locator('.bar-cardio').count(), 1);
  await page.locator('.dot-gym').first().waitFor();
  await noOverflow(page, 'Progress');
  await page.screenshot({ path: path.join(OUT, 'progress.png'), fullPage: true });
  await page.getByRole('combobox', { name: 'Exercise' }).selectOption('seated-row');
  await page.getByText('Finish a set of seated row machine').waitFor();
  await page.getByRole('combobox', { name: 'Exercise' }).selectOption('db-row');
  await page.locator('.dot-gym').first().waitFor();

  // Switch between 2027 full-year, Q1 quarter (stepped goal line), and back to 2026.
  await testId(page, 'progress-period').locator('[data-period="2027"]').click();
  await page.getByRole('heading', { name: '2027 cardio minutes by month' }).waitFor();
  await noOverflow(page, 'Progress 2027');
  await testId(page, 'progress-period').locator('[data-period="Q1"]').click();
  await testId(page, 'quarter-banner').getByText('Q1 2027 · Build & balance').waitFor();
  await page.getByRole('heading', { name: 'Q1 2027 calendar' }).waitFor();
  await noOverflow(page, 'Progress Q1 2027');
  await testId(page, 'progress-period').locator('[data-period="2026"]').click();
  await page.getByRole('heading', { name: '7-week calendar' }).waitFor();

  await page.locator('.calendar [data-date="2026-11-10"]').click();
  await page.getByRole('heading', { name: 'Tuesday, November 10' }).waitFor();

  await nav(page, 'Plan');
  await page.getByRole('heading', { name: '2027 workout plan' }).waitFor();
  await page.getByRole('heading', { name: 'Weekly schedule' }).waitFor();
  await page.getByRole('heading', { name: '2027 quarters' }).waitFor();
  await page.getByRole('heading', { name: 'How weight progression works' }).waitFor();
  await page.getByRole('heading', { name: 'Missed days & busy weeks' }).waitFor();
  await noOverflow(page, 'Plan');
  // These tables scroll inside their own box, so page overflow alone would miss clipped columns.
  for (const [name, table] of [['schedule', page.locator('#plan-schedule table').first()], ['cardio ramp', testId(page, 'cardio-ramp')]]) {
    const clipped = await table.evaluate(t => t.parentElement.scrollWidth - t.parentElement.clientWidth);
    assert.ok(clipped <= 0, `Plan ${name} table is clipped by ${clipped}px`);
  }
  await testId(page, 'cardio-ramp').getByText('75 min floor').waitFor();
  await page.locator('[data-plan-split="upper-body"]').click();
  await page.locator('#plan-gym table').getByText('Shoulder press machine').waitFor({ state: 'visible' });
  await page.locator('[data-plan-split="lower-body"]').click();
  await page.locator('#plan-gym table').getByText('Back extension (45° bench)').waitFor({ state: 'visible' });
  await page.locator('#plan-gym table').getByText('Leg press calf raise').waitFor({ state: 'visible' });
  await page.locator('[data-plan-split="full-body"]').click();
  await page.locator('#plan-gym table').getByText('Chest press machine').waitFor({ state: 'visible' });
  const planText = await page.locator('main').textContent();
  assert.ok(!/LDL|HDL|triglyceride/i.test(planText), 'lab results stay out of the app');
  assert.ok(!planText.includes('[object'), 'the Plan page shows real content');
  assert.ok(await page.getByRole('heading', { name: 'Leg press machine', level: 3 }).isVisible());
  assert.ok(await page.getByText('Goblet squat: Hold one dumbbell').isVisible());
  assert.ok(await page.getByText(/Leg extension machine \(Quads only/).isVisible());
  assert.ok(await page.getByText(/Push-up \(manual · home\): Hands under your shoulders/).isVisible());
  assert.ok(await page.getByText(/Bodyweight squat \(manual · home\): Feet shoulder-width apart/).isVisible());
  assert.ok(await page.getByText(/Floor lat pulldown \(manual · home\): Lie face down/).isVisible());
  assert.ok(await page.getByText(/Towel slider leg curl \(manual · home\): Lie on your back/).isVisible());
  assert.ok(await page.getByText(/Prone floor row \(manual · home\): Lie face down/).isVisible());
  assert.ok(await page.getByText(/Pike push-up \(manual · home\): Start in an inverted-V/).isVisible());
  assert.ok(await page.getByText(/Floor back extension \(manual · home\): Lie face down/).isVisible());
  assert.ok(await page.getByText(/Bodyweight calf raise \(manual · home\): Stand on the floor/).isVisible());
  assert.ok(await page.getByRole('heading', { name: 'Shoulder press machine', level: 3 }).isVisible());
  assert.ok(await page.getByRole('heading', { name: 'Leg press calf raise', level: 3 }).isVisible());
  assert.ok(await page.getByRole('heading', { name: 'Gym cool-down and stretch' }).isVisible());
  assert.ok(await page.getByText('Standing quad stretch: 30 sec each leg').first().isVisible());

  // Theme switcher, reminders, backup, erase, restore.
  await nav(page, 'Settings');
  await noOverflow(page, 'Data');
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('dark');
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark');
  await page.clock.runFor(1500);
  const uploadedIds = cloud.putLog.flat().map(c => c.chunkId);
  assert.ok(uploadedIds.includes('settings'), 'settings + theme auto-synced to cloud');
  assert.ok(uploadedIds.includes('days-2026-11'), 'workout days auto-synced to cloud');

  const countLocalDays = () => page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('workout-tracker', 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const c = db.transaction('days', 'readonly').objectStore('days').count();
      c.onsuccess = () => { db.close(); resolve(c.result); };
      c.onerror = () => reject(c.error);
    };
  }));

  await page.locator('kit-cloud-sync-card button', { hasText: /^\s*Sign out\s*$/ }).click();
  await page.locator('[data-testid="auth-gate"]').waitFor();
  assert.equal(await countLocalDays(), 0, 'local workout days wiped on logout');
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), null, 'theme reset on logout');
  assert.equal(cloud.getDeleteCalls(), 0, 'cloud backup preserved on logout');

  await signIn(page, 'alex', 'test-pass');
  await page.getByRole('heading', { name: 'Today, Nov 11' }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark', 'theme restored from cloud');
  await nav(page, 'Settings');
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('system');
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), null);
  await page.clock.runFor(1200);

  assert.equal(await page.getByLabel('Reminder time').inputValue(), '16:00');
  await page.getByRole('checkbox', { name: 'Daily workout reminder' }).check();
  await page.getByLabel('Reminder time').fill('16:30');
  await page.getByRole('button', { name: 'Remind on Sunday' }).click();
  await page.waitForFunction(() => document.querySelector('button[aria-label="Remind on Sunday"]')?.getAttribute('aria-pressed') === 'true');
  assert.equal(await page.getByRole('button', { name: 'Remind on Sunday' }).getAttribute('aria-pressed'), 'true');
  await page.getByRole('button', { name: 'Test reminder' }).click();
  await page.locator('#toast', { hasText: 'Gym day: Full-body machine workout' }).waitFor();
  const [icsDl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Add to calendar (.ics)' }).click()]);
  assert.equal(icsDl.suggestedFilename(), 'workout-reminders.ics');
  const icsPath = path.join(OUT, icsDl.suggestedFilename());
  await icsDl.saveAs(icsPath);
  const icsText = fs.readFileSync(icsPath, 'utf8');
  assert.match(icsText, /DTSTART:20261109T163000/);
  assert.match(icsText, /SUMMARY:Gym day: Full-body machine workout/);

  await page.getByRole('combobox', { name: 'Smallest weight jump' }).selectOption('10');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
  assert.equal(dl.suggestedFilename(), 'workout-tracker-2026-11-11.json');
  const backupPath = path.join(OUT, dl.suggestedFilename());
  await dl.saveAs(backupPath);
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  assert.equal(backup.days.length, 3);

  await page.getByRole('button', { name: 'Erase all data' }).click();
  await page.locator('dialog').getByRole('button', { name: 'Erase' }).click();
  await page.getByRole('heading', { name: 'Start your 12 weeks' }).waitFor();

  await nav(page, 'Settings');
  await page.locator('input[type=file]').setInputFiles({ name: 'other.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"nope"}') });
  await page.locator('#toast', { hasText: 'not a Workout Tracker backup' }).waitFor();

  await page.locator('input[type=file]').setInputFiles(backupPath);
  await page.locator('dialog').getByRole('button', { name: 'Replace' }).click();
  await page.getByRole('heading', { name: 'Today, Nov 11' }).waitFor();
  await waitText(testId(page, 'week-gym'), '1 of 3 visits');
  await waitText(testId(page, 'week-cardio'), '25 of 150 min');
  assert.equal(await page.getByRole('textbox', { name: 'Note for this day' }).inputValue(), '<img src=x onerror="window.__xss=1">');
  assert.equal(await page.evaluate(() => window.__xss), undefined);

  await nav(page, 'Settings');
  await page.getByRole('combobox', { name: 'Smallest weight jump' }).locator('option[value="10"]').waitFor({ state: 'attached' });
  assert.equal(await page.getByRole('combobox', { name: 'Smallest weight jump' }).inputValue(), '10', 'settings come back with a backup');
  assert.equal(await page.getByRole('checkbox', { name: 'Daily workout reminder' }).isChecked(), true);
  assert.equal(await page.getByLabel('Reminder time').inputValue(), '16:30');
  assert.equal(await page.getByRole('button', { name: 'Remind on Sunday' }).getAttribute('aria-pressed'), 'true');
  await nav(page, 'Today');
  await page.getByRole('heading', { name: 'Today, Nov 11' }).waitFor();

  // The routine and created exercises come back with a backup, and can be logged.
  const restoredTile = page.locator('.exercise-tile', { hasText: 'Cable crunch' });
  assert.equal(await page.locator('.exercise-tile').count(), 6);
  await restoredTile.click();
  const restored = page.locator('.exercise', { hasText: 'Cable crunch' });
  await restored.waitFor();
  await restored.locator('.tick').first().click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await waitText(testId(page, 'set-count'), '1 of 12 sets');
  await closeExercise(page);

  // Narrowest phones.
  await page.setViewportSize({ width: 320, height: 640 });
  await noOverflow(page, 'Today at 320px');
  await page.setViewportSize({ width: 390, height: 844 });

  // Angular Service Worker offline reload.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.getByRole('heading', { name: 'Today, Nov 11' }).waitFor();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('heading', { name: 'Today, Nov 11' }).waitFor();
  await context.setOffline(false);

  // People who ask for less motion get still pictures.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await nav(page, 'Progress');
  await nav(page, 'Today');
  await openExercise(page, 'leg-press');
  await page.getByRole('button', { name: 'Show how to do Leg press machine' }).click();
  await page.getByRole('img', { name: 'Leg press machine: start and finish positions' }).waitFor({ state: 'visible' });
  await closeExercise(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // Dark mode screenshot & installable manifest verification.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: path.join(OUT, 'today-dark.png'), fullPage: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(DIST_ROOT, 'manifest.webmanifest'), 'utf8'));
  for (const icon of manifest.icons) {
    assert.ok(fs.existsSync(path.join(DIST_ROOT, icon.src)), `${icon.src} is missing from dist`);
  }

  // Legacy v1 IndexedDB Migration Test: simulate a user who keyed in data on v1-vanilla and now opens Angular v2.
  const v1Ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await setupMockCloudSync(v1Ctx);
  const v1Page = await v1Ctx.newPage();
  v1Page.on('pageerror', e => errors.push(e.message));
  v1Page.on('console', m => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await v1Page.clock.install({ time: WEDNESDAY });
  await v1Page.goto(URL);
  await v1Page.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('workout-tracker', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('days')) db.createObjectStore('days', { keyPath: 'date' });
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['days', 'kv'], 'readwrite');
        const days = tx.objectStore('days');
        days.clear();
        days.put({
          date: '2026-11-09',
          gym: {
            sets: {
              'leg-press': [{ weight: 80, value: 12, done: true }, { weight: 80, value: 12, done: true }],
              'db-bench': [{ weight: 30, value: 12, done: true }],
              'custom-legacy1': [{ weight: 25, value: 12, done: true }],
            },
            effort: { 'leg-press': 'good' },
            swaps: { 'chest-press': 'db-bench' },
          },
          steps: { 'gp-watch': true },
          cardio: [{ id: 'c-v1', type: 'walk', minutes: 35, hr: 118, talk: true }],
          note: 'Pre-migration vanilla workout',
        });
        const kv = tx.objectStore('kv');
        kv.clear();
        kv.put({
          startDate: '2026-10-26',
          rest: 75,
          beep: false,
          step: 10,
          routine: ['leg-press', 'chest-press', 'custom-legacy1'],
          custom: [{ id: 'custom-legacy1', name: 'Cable curl', kind: 'weight' }],
          reminder: { enabled: true, time: '17:30', days: [1, 3, 5] },
        }, 'settings');
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  });

  await v1Page.reload();
  await signIn(v1Page, 'alex', 'test-pass');
  await v1Page.getByRole('heading', { name: 'Today, Nov 11' }).waitFor();
  await v1Page.getByText('Week 3 of 12').waitFor({ state: 'visible' });
  assert.equal(await v1Page.locator('.exercise-tile').count(), 3, 'v1 custom routine order preserved');
  await v1Page.locator('.exercise-tile', { hasText: 'Cable curl' }).waitFor({ state: 'visible' });
  await openExercise(v1Page, 'leg-press');
  assert.equal(await v1Page.locator('.exercise[data-exercise="leg-press"] .set:not(.head)').first().locator('input').first().inputValue(), '90', 'v1 step=10 and week=3 suggestion computed from v1 logs');
  await closeExercise(v1Page);

  await v1Page.getByRole('button', { name: 'Previous day' }).click();
  await v1Page.getByRole('button', { name: 'Previous day' }).click();
  await v1Page.getByRole('heading', { name: 'Monday, November 9' }).waitFor();
  assert.equal(await v1Page.getByRole('textbox', { name: 'Note for this day' }).inputValue(), 'Pre-migration vanilla workout');
  await v1Page.locator('.exercise-tile', { hasText: 'Dumbbell bench press' }).click();
  await v1Page.locator('.exercise', { hasText: 'Dumbbell bench press' }).getByText('Instead of Chest press machine').waitFor({ state: 'visible' });
  await closeExercise(v1Page);
  await v1Page.getByText('35 min, 118 bpm, talk test passed').waitFor({ state: 'visible' });

  await v1Page.locator('nav button', { hasText: 'Settings' }).click();
  await v1Page.getByLabel('Smallest weight jump').waitFor({ state: 'visible' });
  await v1Page.getByLabel('Smallest weight jump').locator('option[value="10"]').waitFor({ state: 'attached' });
  assert.equal(await v1Page.getByLabel('Smallest weight jump').inputValue(), '10');
  assert.equal(await v1Page.getByLabel('Rest between sets').inputValue(), '75');
  assert.equal(await v1Page.getByLabel('Reminder time').inputValue(), '17:30');
  await v1Page.getByText('Cable curl').waitFor({ state: 'visible' });
  await v1Ctx.close();

  // Verify 2027 schedule auto-selection (Mon Upper) and 100 min January cardio goal.
  const y2027Ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await setupMockCloudSync(y2027Ctx);
  const y2027Page = await y2027Ctx.newPage();
  y2027Page.setDefaultTimeout(5000);
  y2027Page.on('pageerror', e => errors.push(e.message));
  await y2027Page.clock.install({ time: new Date('2027-01-04T09:00:00') });
  await y2027Page.goto(URL);
  await signIn(y2027Page, 'alex2027', 'test-pass');
  await y2027Page.locator('input[type=date]').fill('2027-01-04');
  await y2027Page.getByRole('button', { name: 'Start the plan' }).click();
  await y2027Page.getByRole('heading', { name: 'Today, Jan 4' }).waitFor();
  await y2027Page.getByText('2027 · Q1 · Week 2 · Build & balance').waitFor();
  await waitText(testId(y2027Page, 'plan-title'), 'Upper body and a walk');
  await waitText(testId(y2027Page, 'week-cardio'), '0 of 100 min');
  await y2027Page.locator('[data-routine="upper-pre"]').waitFor();
  await y2027Page.locator('[data-routine="upper-post"]').waitFor();
  await setMode(y2027Page, 'lower-body');
  await y2027Page.locator('[data-routine="lower-pre"]').waitFor();
  await y2027Page.locator('[data-routine="lower-post"]').waitFor();
  await setMode(y2027Page, 'upper-body');
  await y2027Page.locator('[data-routine="upper-pre"]').waitFor();
  await waitText(tile(y2027Page, 'chest-press').locator('[data-testid="tile-plan"]'), '3 × 10–12');
  await waitText(tile(y2027Page, 'shoulder-press').locator('[data-testid="tile-plan"]'), '2 × 10–12');
  await allOpen(y2027Page, 'a gym day with a walk');
  assert.equal(await y2027Page.getByRole('spinbutton', { name: 'Minutes' }).inputValue(), '10', 'post-gym walk prefills 10 min in January');
  await noOverflow(y2027Page, 'Today 2027 Jan 4');
  await y2027Page.locator('nav button', { hasText: 'Progress' }).click();
  await testId(y2027Page, 'quarter-banner').getByText('Q1 2027 · Build & balance').waitFor();
  await y2027Page.locator('[data-period="Q1"][aria-selected="true"]').waitFor();
  await testId(y2027Page, 'progress-period').locator('[data-period="2027"]').click();
  assert.equal(await y2027Page.locator('[data-period="2026"]').count(), 0, 'no 2026 tab for a 2027 start');
  await waitText(testId(y2027Page, 'total-gym'), '0 of 135');
  await waitText(testId(y2027Page, 'total-goal-weeks'), '0 of 45');
  await testId(y2027Page, 'progress-period').locator('[data-period="Q4"]').click();
  await y2027Page.locator('svg').first().getByText('75 min').first().waitFor();
  await y2027Page.locator('svg').first().getByText('150 min').first().waitFor();
  await y2027Ctx.close();

  // Tuesday Dec 29, 2026: the week belongs to the 2027 plan although the year has not changed yet.
  const fixCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await setupMockCloudSync(fixCtx);
  const fix = await fixCtx.newPage();
  fix.setDefaultTimeout(5000);
  fix.on('pageerror', e => errors.push(e.message));
  await fix.clock.install({ time: new Date('2026-12-29T09:00:00') });
  await fix.goto(URL);
  await signIn(fix, 'alexfix', 'test-pass');
  await fix.getByText('synced to your account').waitFor();
  assert.equal(await fix.getByText('Your logs stay on this device').count(), 0);
  await fix.locator('input[type=date]').fill('2026-11-09');
  await fix.getByRole('button', { name: 'Start the plan' }).click();
  await fix.getByRole('heading', { name: 'Today, Dec 29' }).waitFor();

  // Progress opens on the tab that holds this week, and cards are spaced apart on every page.
  const cardsApart = async (host, label) => {
    const gaps = await fix.locator(host).evaluate(el => {
      const boxes = [...el.children].map(c => c.getBoundingClientRect()).filter(b => b.height > 0);
      return boxes.slice(1).map((b, i) => Math.round(b.top - boxes[i].bottom));
    });
    assert.ok(gaps.length > 0 && gaps.every(g => g === 16), `${label} card gaps: ${gaps}`);
    await noOverflow(fix, label);
  };
  await nav(fix, 'Progress');
  await fix.locator('[data-period="Q1"][aria-selected="true"]').waitFor();
  await fix.locator('.calendar [data-date="2026-12-29"]').waitFor();
  await cardsApart('wt-progress-page', 'Progress');
  await nav(fix, 'Plan');
  await fix.locator('wt-plan-page').waitFor();
  await cardsApart('wt-plan-page', 'Plan');
  await nav(fix, 'Settings');
  await fix.locator('wt-data-page').waitFor();
  await cardsApart('wt-data-page', 'Data');
  await nav(fix, 'Today');
  await setMode(fix, 'lower-body');
  await tile(fix, 'leg-press').waitFor();
  await cardsApart('wt-today-page', 'Today');

  // Back closes the sheet, keeps the page and scroll position, saves what was being typed, and returns focus.
  const sheet = testId(fix, 'exercise-modal');
  const focusInSheet = () => fix.evaluate(() => Boolean(document.activeElement.closest('[data-testid="exercise-modal"]')));
  const focusedTile = () => fix.evaluate(() => document.activeElement.getAttribute('data-exercise'));
  await fix.evaluate(() => window.scrollTo(0, 60));
  await openExercise(fix, 'leg-press');
  await fix.waitForFunction(() => document.activeElement.closest('[data-testid="exercise-modal"]'));
  const scrolled = await fix.evaluate(() => window.scrollY);
  assert.ok(scrolled > 0, 'the page is scrolled');
  await weight(fix, 'leg-press', 0).fill('165');
  await fix.goBack();
  await sheet.waitFor({ state: 'hidden' });
  await fix.getByRole('heading', { name: 'Today, Dec 29' }).waitFor();
  assert.equal(await fix.evaluate(() => window.scrollY), scrolled, 'Back keeps the scroll position');
  assert.equal(await focusedTile(), 'leg-press');
  await waitText(tile(fix, 'leg-press').locator('[data-testid="tile-badge"]'), '165 lb');

  // The typed weight survives closing, stepping to another exercise, and a reload, without counting as a done set.
  await openExercise(fix, 'leg-press');
  assert.equal(await weight(fix, 'leg-press', 0).inputValue(), '165');
  await weight(fix, 'leg-press', 0).fill('170');
  await fix.getByRole('button', { name: 'Next exercise' }).click();
  await fix.getByRole('button', { name: 'Previous exercise' }).click();
  assert.equal(await weight(fix, 'leg-press', 0).inputValue(), '170');
  await weight(fix, 'leg-press', 0).fill('175');
  await fix.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });
  await fix.reload();
  await waitText(tile(fix, 'leg-press').locator('[data-testid="tile-plan"]'), '3 × 10–12');
  await openExercise(fix, 'leg-press');
  assert.equal(await weight(fix, 'leg-press', 0).inputValue(), '175');

  // The rest timer carries on after a reload, and Skip clears it for good.
  await tick(fix, 'leg-press', 0).click();
  await fix.locator('#rest').waitFor();
  for (let i = 0; i < 40; i++) {
    await fix.keyboard.press(i < 30 ? 'Tab' : 'Shift+Tab');
    assert.ok(
      (await focusInSheet()) || (await fix.evaluate(() => Boolean(document.activeElement.closest('#rest, #toast')))),
      'Tab stays in the sheet and timer',
    );
  }
  await fix.clock.fastForward(20000);
  await fix.reload();
  await fix.locator('#rest').waitFor();
  await waitText(fix.locator('#rest-label'), 'Rest · Leg press machine');
  const [mins, secs] = (await fix.locator('#rest-time').textContent()).trim().split(':').map(Number);
  const left = mins * 60 + secs;
  assert.ok(left > 40 && left <= 70, `timer resumed with ${left}s left`);
  await fix.locator('[data-rest="skip"]').click();
  await fix.reload();
  await tile(fix, 'leg-press').waitFor();
  assert.equal(await fix.locator('#rest').isVisible(), false);

  // A double tap on Close goes back once, and removing an exercise leaves no extra Back step.
  await nav(fix, 'Plan');
  await fix.locator('wt-plan-page').waitFor();
  await nav(fix, 'Today');
  await openExercise(fix, 'leg-curl');
  await fix.getByRole('button', { name: 'Close exercise' }).evaluate(b => { b.click(); b.click(); });
  await sheet.waitFor({ state: 'hidden' });
  await tile(fix, 'leg-curl').waitFor();
  await openExercise(fix, 'leg-curl');
  await exercise(fix, 'leg-curl').getByRole('button', { name: 'Remove Seated leg curl machine' }).click();
  await exercise(fix, 'leg-curl').getByRole('button', { name: 'Today only' }).last().click();
  await sheet.waitFor({ state: 'hidden' });
  await fix.waitForFunction(() => !history.state?.wtSheet);
  await fix.goBack();
  await fix.locator('wt-plan-page').waitFor();
  await fixCtx.close();

  // A whole workout, from the warm-up to the cool-down.
  const flowCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await setupMockCloudSync(flowCtx);
  const flow = await flowCtx.newPage();
  flow.setDefaultTimeout(5000);
  flow.on('pageerror', e => errors.push(e.message));
  await flow.clock.install({ time: new Date('2026-12-24T18:00:00') });
  await flow.goto(URL);
  await signIn(flow, 'alexflow', 'test-pass');
  await flow.locator('input[type=date]').fill('2026-11-09');
  await flow.getByRole('button', { name: 'Start the plan' }).click();
  await flow.getByRole('heading', { name: 'Lower body and a walk' }).waitFor();
  const boxOf = loc => loc.evaluate(e => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
  const tabsTop = (await boxOf(flow.locator('.tab-bar'))).top;
  assert.equal(await flow.locator('.exercise-tile').count(), 5);
  const shape = await flow.locator('.exercise-tile').first().evaluate(e => e.getBoundingClientRect().width / e.getBoundingClientRect().height);
  assert.ok(Math.abs(shape - 1) < 0.02, `tiles are square, not ${shape}`);
  assert.ok(await testId(flow, 'mode-switcher').isVisible(), 'workout types are always shown');
  await allOpen(flow, 'Today');
  assert.equal(await flow.locator('.app-header').isVisible(), false);
  assert.deepEqual((await flow.locator('.tab-btn').allTextContents()).map(t => t.trim()), ['Today', 'Progress', 'Plan', 'Settings']);
  assert.equal((await flow.locator('.tab-btn[aria-current="page"]').textContent()).trim(), 'Today');
  const small = await flow.locator('main button:visible, nav button, main summary').evaluateAll(els =>
    els.filter(e => e.getBoundingClientRect().height < 43.5).map(e => e.textContent.trim()));
  assert.deepEqual(small, [], 'every button is at least 44px tall');

  const [pageColor, bodyColor] = await flow.evaluate(() => [document.documentElement, document.body].map(e => getComputedStyle(e).backgroundColor));
  assert.equal(pageColor, bodyColor, 'short pages keep one background color');

  assert.equal(await flow.getByRole('button', { name: /^(Start workout|Continue)/ }).count(), 0, 'exercises are opened from their tiles');
  assert.equal(await flow.locator('.exercise-tile.is-next').count(), 0, 'nothing is outlined before the first set');
  await openExercise(flow, 'leg-press');
  await weight(flow, 'leg-press', 0).fill('150');
  for (const n of [0, 1, 2]) await tick(flow, 'leg-press', n).click();

  // The timer is at the bottom edge while the sheet covers the tabs, and on top of the tabs otherwise.
  const rest = flow.locator('#rest');
  await rest.waitFor();
  assert.equal(Math.round((await boxOf(rest)).bottom), 844);
  await closeExercise(flow);
  assert.equal(Math.round((await boxOf(rest)).bottom), Math.round(tabsTop));
  await flow.getByRole('button', { name: 'Skip' }).click();

  // The bottom tabs stay on every screen size, and nothing is folded, hidden or cut off.
  for (const [width, height] of [[320, 640], [390, 844], [820, 1180], [1440, 900]]) {
    await flow.setViewportSize({ width, height });
    const bar = await flow.locator('.tab-bar').evaluate(e => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.bottom].map(Math.round); });
    assert.deepEqual(bar, [0, width, height], `tabs are at the bottom at ${width}px`);
    for (const tab of ['Progress', 'Plan', 'Settings', 'Today']) {
      await nav(flow, tab);
      await noOverflow(flow, `${tab} at ${width}px`);
      const cut = await flow.locator('.chart-plot svg').evaluateAll(svgs => svgs.flatMap(svg => {
        const box = svg.getBoundingClientRect();
        return [...svg.querySelectorAll('text')].filter(t => { const r = t.getBoundingClientRect(); return r.left < box.left - 1 || r.right > box.right + 1; }).map(t => t.textContent.trim());
      }));
      assert.deepEqual(cut, [], `chart labels fit at ${width}px`);
    }
    await tile(flow, 'leg-press').waitFor();
    const shapes = await flow.locator('.exercise-tile').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return r.width / r.height; }));
    assert.ok(shapes.length === 5 && shapes.every(x => Math.abs(x - 1) < 0.02), `tiles are square at ${width}px: ${shapes}`);
    await allOpen(flow, `Today at ${width}px`);
    assert.ok(await testId(flow, 'mode-switcher').isVisible(), `workout types are shown at ${width}px`);
  }
  // On a wide screen the week and the note sit beside the workout.
  const besides = await flow.evaluate(() => ['.today-work', '.today-week', '.today-notes'].map(q => Math.round(document.querySelector(q).getBoundingClientRect().left)));
  assert.ok(besides[1] > besides[0] && besides[1] === besides[2], `side column: ${besides}`);
  await flow.setViewportSize({ width: 390, height: 844 });

  assert.match(await flow.evaluate(() => getComputedStyle(document.body).fontFamily), /^system-ui/, 'the device font is used');

  assert.equal(await flow.locator('.exercise-tile.is-next').getAttribute('data-exercise'), 'leg-curl');
  await waitText(testId(flow, 'set-count'), '3 of 13 sets');
  assert.equal(await testId(flow, 'plan-done-badge').count(), 0, 'one exercise is not the whole workout');
  await waitText(testId(flow, 'week-gym'), '1 of 3 visits');

  // Done shows once the exercises and the walk are both logged.
  for (const id of ['leg-curl', 'back-extension', 'leg-press-calf', 'plank']) {
    await openExercise(flow, id);
    const boxes = exercise(flow, id).locator('.set:not(.head)');
    for (let n = 0; n < (await boxes.count()); n++) {
      const first = boxes.nth(n).locator('input').first();
      if (!(await first.inputValue())) await first.fill('50');
      await tick(flow, id, n).click();
    }
    await closeExercise(flow);
  }
  assert.equal(await flow.locator('.exercise-tile.is-next').count(), 0);
  assert.equal(await testId(flow, 'plan-done-badge').count(), 0, 'the walk is still to do');
  await flow.getByRole('button', { name: 'Log cardio', exact: true }).click();
  await flow.getByText('10 min', { exact: true }).waitFor();
  await waitText(testId(flow, 'plan-done-badge'), 'Done');
  for (const box of await flow.locator('[data-routine="lower-post"]').getByRole('checkbox').all()) await box.check();
  await allOpen(flow, 'a finished workout');

  // A section closed by hand is open again on the next day that is shown.
  await flow.locator('[data-routine="lower-pre"] summary').click();
  assert.equal(await flow.locator('[data-routine="lower-pre"]').evaluate(e => e.open), false);

  // An earlier day can still be logged, and the Today tab comes back to today.
  await prevDay(flow);
  await prevDay(flow);
  await flow.getByRole('heading', { name: 'Tuesday, December 22' }).waitFor();
  await flow.getByRole('button', { name: 'Log cardio', exact: true }).click();
  await waitText(testId(flow, 'plan-done-badge'), 'Done');
  await nav(flow, 'Today');
  await flow.getByRole('heading', { name: 'Today, Dec 24' }).waitFor();
  await allOpen(flow, 'back on Today');

  // Changes that cannot be uploaded are pointed out on the page now that the top bar is gone.
  await flowCtx.setOffline(true);
  await flow.getByRole('textbox', { name: 'Note for this day' }).fill('No signal');
  await flow.clock.runFor(1500);
  await testId(flow, 'sync-notice').getByText('Offline').waitFor();
  await flowCtx.setOffline(false);

  // Signing out from Settings leads back to Today after the next sign-in.
  await nav(flow, 'Settings');
  await flow.getByRole('heading', { name: 'Settings', level: 1 }).waitFor();
  await flow.waitForFunction(() => !document.querySelector('[data-testid="sync-notice"]'));
  await flow.locator('kit-cloud-sync-card button', { hasText: /^\s*Sign out\s*$/ }).click();
  await signIn(flow, 'alexflow', 'test-pass');
  await flow.getByRole('heading', { name: 'Today, Dec 24' }).waitFor();
  assert.equal((await flow.locator('.tab-btn[aria-current="page"]').textContent()).trim(), 'Today');
  await flowCtx.close();

  // Expanded rest options (120s sets, 180s between exercises, and Off).
  const restCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await setupMockCloudSync(restCtx);
  const rp = await restCtx.newPage();
  rp.setDefaultTimeout(5000);
  rp.on('pageerror', e => errors.push(e.message));
  await rp.clock.install({ time: new Date('2026-11-09T09:00:00') });
  await rp.goto(URL);
  await signIn(rp, 'alexrest', 'test-pass');
  await rp.locator('input[type=date]').fill('2026-11-09');
  await rp.getByRole('button', { name: 'Start the plan' }).click();
  await rp.getByRole('heading', { name: 'Today, Nov 9' }).waitFor();

  await nav(rp, 'Settings');
  await rp.getByRole('combobox', { name: 'Rest between sets' }).selectOption('120');
  await rp.getByRole('combobox', { name: 'Rest between exercises' }).selectOption('180');
  await nav(rp, 'Today');

  await openExercise(rp, 'leg-press');
  await weight(rp, 'leg-press', 0).fill('60');
  await tick(rp, 'leg-press', 0).click();
  await rp.locator('#rest').waitFor();
  await waitText(rp.locator('#rest-label'), 'Rest · Leg press machine');
  await waitText(rp.locator('#rest-time'), '2:00');
  await tick(rp, 'leg-press', 1).click();
  await waitText(rp.locator('#rest-label'), 'Rest · Next exercise');
  await waitText(rp.locator('#rest-time'), '3:00');
  await closeExercise(rp);

  await nav(rp, 'Settings');
  await rp.getByRole('combobox', { name: 'Rest between exercises' }).selectOption('0');
  await nav(rp, 'Today');

  await openExercise(rp, 'chest-press');
  await weight(rp, 'chest-press', 0).fill('40');
  await tick(rp, 'chest-press', 0).click();
  await rp.locator('#rest').waitFor();
  await waitText(rp.locator('#rest-label'), 'Rest · Chest press machine');
  await waitText(rp.locator('#rest-time'), '2:00');
  await tick(rp, 'chest-press', 1).click();
  await rp.locator('#rest').waitFor({ state: 'hidden' });
  await closeExercise(rp);
  await restCtx.close();

  // Session timing: auto-start, live clock, actual-vs-target rest audit, pause/resume/finish, timeline, and 44px/overflow checks.
  const sessionCtx = await browser.newContext({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });
  await setupMockCloudSync(sessionCtx);
  const sp = await sessionCtx.newPage();
  sp.setDefaultTimeout(5000);
  sp.on('pageerror', e => errors.push(e.message));
  await sp.clock.install({ time: new Date('2026-11-09T09:00:00') });
  await sp.goto(URL);
  await signIn(sp, 'alexsess', 'test-pass');
  await sp.locator('input[type=date]').fill('2026-11-09');
  await sp.getByRole('button', { name: 'Start the plan' }).click();
  await sp.getByRole('heading', { name: 'Today, Nov 9' }).waitFor();

  await testId(sp, 'session-timing-card').waitFor();
  await waitText(testId(sp, 'session-status'), 'Not started · 0:00');
  await noOverflow(sp, 'Session timing at 320px');

  await openExercise(sp, 'leg-press');
  await weight(sp, 'leg-press', 0).fill('80');
  await tick(sp, 'leg-press', 0).click();
  await sp.locator('#rest').waitFor();
  await sp.getByRole('button', { name: '15 seconds more' }).click();
  await sp.clock.fastForward(106000);
  await sp.locator('#rest').waitFor({ state: 'hidden' });

  await tick(sp, 'leg-press', 1).click();
  await sp.locator('#rest').waitFor();
  await sp.clock.fastForward(30000);
  await sp.getByRole('button', { name: 'Skip' }).click();
  await sp.locator('#rest').waitFor({ state: 'hidden' });
  await closeExercise(sp);

  await testId(sp, 'session-timing-card').waitFor();
  await waitText(testId(sp, 'avg-set-rest'), 'Avg set rest: 1m 46s');
  await waitText(testId(sp, 'avg-ex-rest'), 'Avg transition: 30s');
  await waitText(testId(sp, 'skipped-rest-count'), 'Skipped: 1');

  await testId(sp, 'session-pause').click();
  await sp.locator('[data-testid="session-resume"]').waitFor();
  await testId(sp, 'session-resume').click();
  await testId(sp, 'session-finish').click();
  await sp.locator('[data-testid="session-reopen"]').waitFor();

  await testId(sp, 'session-timing-toggle').click();
  await testId(sp, 'session-timeline').waitFor();
  const timelineText = await testId(sp, 'session-timeline').textContent();
  assert.ok(timelineText.includes('Session started'));
  assert.ok(timelineText.includes('Leg press machine · Set 1'));
  assert.ok(timelineText.includes('completed, +16s'));
  assert.ok(timelineText.includes('skipped, -60s'));
  assert.ok(timelineText.includes('Session finished'));
  const smallSess = await sp.locator('[data-testid="session-timing-card"] button:visible').evaluateAll(els =>
    els.filter(e => e.getBoundingClientRect().height < 43.5).map(e => e.textContent.trim()));
  assert.deepEqual(smallSess, [], 'session timing buttons are at least 44px tall');
  await noOverflow(sp, 'Session timeline at 320px');
  await sessionCtx.close();

  assert.deepEqual(errors, [], 'page errors');
  assert.deepEqual(external, [], 'requests to other sites');
  await browser.close();
  server.close();
  console.log('Browser test + v1 data migration check passed.');
})().catch(e => { console.error(e); process.exit(1); });
