import { test, expect, type Page } from '@playwright/test';
import { dispatchSteps, type Step } from './helpers/pointers';

async function boot(page: Page) {
  const errors: string[] = [];
  // WebKit logs WebGL errors (e.g. deleting another context's object) as console errors, Chromium
  // as warnings: count both, so a GL misuse after a restore fails on every engine.
  page.on('console', (m) => {
    if (m.type() === 'error' || (m.type() === 'warning' && m.text().startsWith('WebGL:'))) errors.push(m.text());
  });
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

test('a software renderer starts at low quality; high still renders when chosen', async ({ page }) => {
  const errors = await boot(page);
  const renderer = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="viewport"] canvas');
    const gl = (canvas?.getContext('webgl2') ?? canvas?.getContext('webgl')) as WebGL2RenderingContext | null | undefined;
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return String((ext && gl!.getParameter(ext.UNMASKED_RENDERER_WEBGL)) ?? gl?.getParameter(gl.RENDERER) ?? '');
  });
  test.info().annotations.push({ type: 'renderer', description: renderer });
  // Headless Chromium draws with SwiftShader: the probe must not pick the 2048 soft-shadow level.
  if (/SwiftShader|llvmpipe/i.test(renderer)) {
    await expect.poll(() => page.evaluate(() => window.__ripple!.getQuality())).toBe('low');
  }
  // The heaviest automatic level still works when chosen: soft shadows redraw after a pose change.
  await page.evaluate(() => window.__ripple!.setQuality('high'));
  await page.evaluate(() => window.__ripple!.rotateBone('char-1', 'leftUpperArm', [0, 0, 0.3826834, 0.9238795]));
  await expect.poll(() => paintedPixels(page), { timeout: 15_000 }).toBeGreaterThan(200);
  expect(errors).toEqual([]);
});

test('context loss mid-drag leaves no open edit', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => window.__ripple!.rotateBone('char-1', 'head', [0, 0.3826834, 0, 0.9238795]));
  await page.evaluate(() => window.__ripple!.select({ objectId: 'char-1', bone: 'leftUpperArm' }));
  await page.waitForFunction(() => !!window.__ripple!.getGizmoScreen());
  const g = (await page.evaluate(() => window.__ripple!.getGizmoScreen()))!;
  const pts = g.axes.y.screenPoints;
  const p = (i: number) => ({ x: pts[i]![0], y: pts[i]![1] });
  const docBefore = await page.evaluate(() => JSON.stringify(window.__ripple!.getDoc()));
  // Press on the Y ring and move a little, then keep the pointer down.
  await dispatchSteps(page, [
    { type: 'pointerdown', id: 3, pointerType: 'pen', ...p(0), frames: 1 },
    ...[1, 2, 3, 4].map((i): Step => ({ type: 'pointermove', id: 3, pointerType: 'pen', ...p(i), frames: 1 })),
  ]);
  await page.evaluate(() => window.__ripple!.loseContext());
  await expect(page.getByText('Restoring view…')).toBeVisible();
  await page.evaluate(() => window.__ripple!.restoreContext());
  await expect(page.getByText('Restoring view…')).toBeHidden();
  await page.waitForFunction(() => !!window.__ripple?.getJointScreenPoint('char-1', 'hips'));
  expect(await page.evaluate(() => JSON.stringify(window.__ripple!.getDoc()))).toBe(docBefore);
  // History is not stuck: undo takes back the head rotation made before the drag.
  await page.evaluate(() => window.__ripple!.undo());
  expect(await page.evaluate(() => window.__ripple!.getDoc().objects['char-1']!.pose.head ?? null)).toBeNull();
});
