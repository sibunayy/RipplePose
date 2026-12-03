import { test, expect } from '@playwright/test';

test('a genuine mannequin load failure is logged and toasted; the app stays usable', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  // The engine worker's first request; with nothing cached yet the engine cannot start.
  await page.context().route('**/mh/manifest.json*', (r) => r.fulfill({ status: 503, body: 'down' }));
  await page.goto('./?e2e');
  await expect(page.locator('.toast')).toContainText("Couldn't load the mannequin — check your connection and reload.");
  expect(errors.some((e) => e.includes('MakeHuman engine failed to load'))).toBe(true);
  // The shell survived the failure.
  await expect(page.getByRole('button', { name: 'Focus mode', exact: true })).toBeVisible();
});

test('model requests cut off by a reload report nothing', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  // Hold the first load's base-mesh request so the reload aborts it mid-flight.
  let held = 0;
  await page.context().route('**/mh/base.bin.gz*', async (r) => {
    if (held++ === 0) return; // never answered
    await r.continue();
  });
  await page.goto('./?e2e');
  await expect.poll(() => held).toBe(1);
  await page.reload();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  await expect(page.locator('.toast')).toHaveCount(0);
  expect(errors).toEqual([]);
});
