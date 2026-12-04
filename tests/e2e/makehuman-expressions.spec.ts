import { test, expect } from '@playwright/test';
import { openTab, settled } from './helpers/ui';

/*
 * Phase 6: facial expressions on the Pose panel. A preset reaches the MakeHuman engine (its face
 * units join the target stack), the strength slider changes it, undo restores the face.
 * Set EXPRESSION_SHOTS=<dir> to also save a picture per preset.
 */
test.describe.configure({ timeout: 90_000 });

const doc = (page: import('@playwright/test').Page) => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.expression ?? null);

test('expressions: presets and strength change the face through the engine, and undo', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?e2e');
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  await page.evaluate(() => window.__ripple!.makeHumanIdle());
  const neutralStack = await page.evaluate(() => window.__ripple!.getMakeHumanPerf().lastStack);
  await openTab(page, 'pose');

  const card = page.getByTestId('section-expression');
  await card.scrollIntoViewIfNeeded();
  await expect(page.getByTestId('expression-neutral')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('slider-expression-amount')).toBeDisabled();
  // a greyed-out slider offers no (tiny) reset button
  await expect(page.getByRole('button', { name: /^Reset Strength/ })).toHaveCount(0);

  const units = { smile: 8, frown: 7, surprised: 7, eyesClosed: 2 } as const;
  for (const [preset, n] of Object.entries(units)) {
    await page.getByTestId(`expression-${preset}`).click();
    await expect(page.getByTestId(`expression-${preset}`)).toHaveAttribute('aria-checked', 'true');
    expect(await doc(page)).toEqual({ preset, amount: 1 });
    await page.evaluate(() => window.__ripple!.makeHumanIdle());
    // the preset's face units are in the engine's target stack
    await expect.poll(() => page.evaluate(() => window.__ripple!.getMakeHumanPerf().lastStack)).toBe(neutralStack + n);
    await settled(page);
    const dir = process.env.EXPRESSION_SHOTS;
    if (dir) await page.getByTestId('viewport').screenshot({ path: `${dir}/${info.project.name}-${preset}.png` });
  }

  // strength
  await page.getByTestId('expression-smile').click();
  await page.getByTestId('slider-expression-amount').fill('0.4');
  await expect.poll(() => doc(page)).toEqual({ preset: 'smile', amount: 0.4 });
  await page.evaluate(() => window.__ripple!.makeHumanIdle());

  // back to neutral removes it; undo brings the half smile back
  await page.getByTestId('expression-neutral').click();
  expect(await doc(page)).toBeNull(); // (the default body's neutral face is cached: no engine run)
  await page.evaluate(() => window.__ripple!.makeHumanIdle());
  await page.evaluate(() => window.__ripple!.undo());
  expect(await doc(page)).toEqual({ preset: 'smile', amount: 0.4 });
  expect(errors).toEqual([]);
});
