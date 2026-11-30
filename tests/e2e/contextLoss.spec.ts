import { test, expect, type Page } from '@playwright/test';

async function boot(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?e2e');
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple?.getJointScreenPoint('char-1', 'hips'));
  return errors;
}

/** Whether the current canvas shows anything but its clear colour (read from the GL framebuffer). */
const paintedPixels = (page: Page) => page.evaluate(() => window.__ripple!.countPaintedPixels());

test('scene survives forced context loss', async ({ page }) => {
  const errors = await boot(page);
  const docBefore = await page.evaluate(() => JSON.stringify(window.__ripple!.getDoc()));
  expect(await paintedPixels(page)).toBeGreaterThan(200);

  await page.evaluate(() => window.__ripple!.loseContext());
  const overlay = page.getByRole('status').filter({ hasText: 'Restoring view…' });
  await expect(overlay).toBeVisible();
  // Non-blocking: the app shell stays interactive underneath.
  await expect(page.getByTestId('app-shell')).toBeVisible();

  await page.evaluate(() => window.__ripple!.restoreContext());
  await expect(overlay).toBeHidden();
  await page.waitForFunction(() => !!window.__ripple?.getJointScreenPoint('char-1', 'hips'));
  await expect.poll(() => paintedPixels(page), { timeout: 15_000 }).toBeGreaterThan(200);

  expect(await page.evaluate(() => JSON.stringify(window.__ripple!.getDoc()))).toBe(docBefore);
  expect(errors).toEqual([]);
});

test('a restore that never comes offers a reload', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => window.__ripple!.loseContext());
  const btn = page.getByRole('button', { name: 'Reload' });
  await expect(page.getByText('Reload to restore the 3D view')).toBeVisible({ timeout: 8000 });
  const box = (await btn.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
});

test('quality can be overridden and is remembered', async ({ page }) => {
  await boot(page);
  await expect.poll(() => page.evaluate(() => window.__ripple!.getQuality())).toMatch(/^(low|medium|high|ultra)$/);
  await page.evaluate(() => window.__ripple!.setQuality('low'));
  expect(await page.evaluate(() => window.__ripple!.getQuality())).toBe('low');
  await page.reload();
  await page.waitForFunction(() => !!window.__ripple?.getJointScreenPoint('char-1', 'hips'));
  expect(await page.evaluate(() => window.__ripple!.getQuality())).toBe('low');
  const info = await page.evaluate(() => window.__ripple!.getRendererInfo());
  expect(info.geometries).toBeGreaterThan(0);
  expect(info.programs).toBeGreaterThan(0);
});
