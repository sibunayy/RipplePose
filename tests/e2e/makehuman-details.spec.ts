import { test, expect, type Page } from '@playwright/test';
import type { BodyParams } from '../../src/doc/types';
import { openTab } from './helpers/ui';

test.describe.configure({ timeout: 60_000 });

const body = (page: Page) => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body) as Promise<BodyParams>;
const stack = (page: Page) => page.evaluate(() => window.__ripple!.getMakeHumanPerf().lastStack);

async function openDetails(page: Page) {
  const weight = page.getByRole('slider', { name: 'Weight' });
  if (!(await weight.isVisible())) await openTab(page, 'body');
  await expect(weight).toBeVisible();
  const head = page.getByTestId('section-body-details').getByRole('button').first();
  await head.scrollIntoViewIfNeeded();
  await head.click();
  await expect(page.getByTestId('details-panel')).toBeVisible();
}

test('detail sliders change the body, mirror left/right, reset and undo', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?e2e');
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  await openDetails(page);
  await page.evaluate(() => window.__ripple!.makeHumanIdle());
  const before = await stack(page);

  // Face → Nose (an unsided, opposed slider).
  await page.getByTestId('details-group-face').click();
  await page.getByTestId('details-section-nose').click();
  const hump = page.getByTestId('detail-slider-nose-nose-hump-decr-incr');
  await hump.scrollIntoViewIfNeeded();
  await hump.fill('0.6');
  await expect.poll(async () => (await body(page)).details['nose/nose-hump-decr-incr']).toBeCloseTo(0.6);
  await page.evaluate(() => window.__ripple!.makeHumanIdle());
  await expect.poll(() => stack(page)).toBe(before + 1);

  // Search finds a sided slider; with "Mirror left/right" on, one move sets both sides.
  await page.getByTestId('details-search').fill('upper arm width');
  const arm = page.getByTestId('detail-slider-arms-upperarm-scale-horiz-decr-incr-left');
  await arm.fill('-0.5');
  await expect.poll(async () => (await body(page)).details['arms/upperarm-scale-horiz-decr-incr:right']).toBeCloseTo(-0.5);
  expect((await body(page)).details['arms/upperarm-scale-horiz-decr-incr:left']).toBeCloseTo(-0.5);

  // "Changed only" lists both changed sliders; reset clears them in one undo step.
  await page.getByTestId('details-search').fill('');
  await page.getByTestId('details-changed-only').check();
  await expect(page.getByTestId('detail-nose-nose-hump-decr-incr')).toBeVisible();
  await page.getByTestId('details-reset').click();
  await expect.poll(async () => Object.keys((await body(page)).details)).toEqual([]);
  await page.evaluate(() => window.__ripple!.undo());
  await expect.poll(async () => Object.keys((await body(page)).details).length).toBe(3);
  expect(errors).toEqual([]);
});
