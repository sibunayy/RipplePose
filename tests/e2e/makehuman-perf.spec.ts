import { test, expect, type Page } from '@playwright/test';

/**
 * MakeHuman engine speed check: moves every main body slider through its range the way a drag
 * does (several values a frame apart), waits for the figure to settle, and records the engine's
 * own numbers. The budgets are for a real iPad (engine ≤ 8 ms per change, main thread ≤ 4 ms);
 * CI machines and emulated devices differ, so this test only fails on numbers far outside them
 * and attaches the measurements for the phase report.
 */

const SLIDERS = ['gender', 'age', 'muscle', 'weight', 'height', 'proportions', 'cupsize', 'firmness'] as const;
const STEPS = [0.2, 0.35, 0.5, 0.65, 0.8, 1, 0.75, 0.5, 0.25, 0, 0.5];

async function boot(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?e2e&perf');
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  await page.evaluate(() => window.__ripple!.makeHumanIdle());
  return errors;
}

test('MakeHuman engine: every slider drag stays responsive', async ({ page }, info) => {
  // ~100 engine round trips plus 14.6 MB of first-time target downloads: 53-78 s locally, and the
  // CI runners' software WebGL is about 2x slower (a run on a busy runner overran 120 s).
  test.setTimeout(240_000);
  const errors = await boot(page);
  await expect(page.getByTestId('mh-perf-panel')).toBeVisible();
  const startup = await page.evaluate(() => window.__ripple!.getMakeHumanPerf());

  const rows: { slider: string; engineMs: number[]; roundTripMs: number[]; mainMs: number[]; garmentMs: number[]; stack: number }[] = [];
  for (const key of SLIDERS) {
    const row = { slider: key, engineMs: [] as number[], roundTripMs: [] as number[], mainMs: [] as number[], garmentMs: [] as number[], stack: 0 };
    // firmness only matters on a female-leaning figure (like the panel)
    if (key === 'firmness') await page.evaluate(() => window.__ripple!.setBody('char-1', { gender: 0 }));
    for (const v of STEPS) {
      const before = await page.evaluate(() => window.__ripple!.getMakeHumanPerf().runs);
      await page.evaluate(([k, val]) => window.__ripple!.setBody('char-1', { [k]: val }), [key, v] as const);
      await page.evaluate(() => window.__ripple!.makeHumanIdle());
      const p = await page.evaluate(() => window.__ripple!.getMakeHumanPerf());
      if (p.runs > before) {
        row.engineMs.push(p.lastEngineMs);
        row.roundTripMs.push(p.lastRoundTripMs);
        row.mainMs.push(p.lastMainMs);
        row.garmentMs.push(p.lastGarmentMs);
        row.stack = Math.max(row.stack, p.lastStack);
      }
    }
    rows.push(row);
  }

  // A fast drag: many values without waiting; only the newest is computed.
  for (let i = 0; i <= 30; i++) await page.evaluate((w) => window.__ripple!.setBody('char-1', { weight: w }), i / 30);
  await page.evaluate(() => window.__ripple!.makeHumanIdle());
  const end = await page.evaluate(() => window.__ripple!.getMakeHumanPerf());
  const body = await page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body);
  expect(body.weight).toBe(1);

  const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
  const all = rows.flatMap((r) => r.engineMs);
  const median = med(all);
  const report = {
    project: info.project.name,
    startupMs: startup.initMs,
    medianEngineMs: median,
    maxEngineMs: Math.max(...all),
    medianMainThreadMs: med(rows.flatMap((r) => r.mainMs)),
    maxMainThreadMs: end.maxMainMs,
    medianGarmentRefitMs: med(rows.flatMap((r) => r.garmentMs)),
    maxGarmentRefitMs: end.maxGarmentMs,
    cachedTargets: end.cachedTargets,
    cachedMB: +(end.cachedBytes / 1048576).toFixed(1),
    downloadedMB: +(end.bytesFetched / 1048576).toFixed(1),
    runs: end.runs,
    droppedRequests: end.dropped,
    sliders: rows.map((r) => ({ slider: r.slider, stack: r.stack, engineMs: r.engineMs.map((m) => +m.toFixed(2)), mainMs: r.mainMs.map((m) => +m.toFixed(1)), garmentMs: r.garmentMs.map((m) => +m.toFixed(1)), roundTripMs: r.roundTripMs.map((m) => +m.toFixed(1)) })),
  };
  console.log(`makehuman-perf ${info.project.name}: ${JSON.stringify({ ...report, sliders: undefined })}`);
  await info.attach('makehuman-perf.json', { body: JSON.stringify(report, null, 1), contentType: 'application/json' });

  expect(all.length).toBeGreaterThan(SLIDERS.length * 5);
  expect(end.dropped).toBeGreaterThan(0); // the fast drag coalesced
  // Far-outside-budget guards (see the header): the real budgets are 8 ms / 50 ms / 4 ms on iPad.
  expect(median).toBeLessThan(40);
  expect(report.maxEngineMs).toBeLessThan(250);
  expect(end.maxMainMs).toBeLessThan(100);
  expect(errors).toEqual([]);
});
