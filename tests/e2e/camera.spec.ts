import { test, expect, type Page } from '@playwright/test';
import type { CameraState } from '../../src/doc/types';
import { canvasCenter, dispatchSteps, multiTap, pinch, tap, touchDrag } from './helpers/pointers';

function azimuth(c: CameraState) {
  return Math.atan2(c.position[0] - c.target[0], c.position[2] - c.target[2]);
}
function distance(c: CameraState) {
  return Math.hypot(...c.position.map((v, i) => v - c.target[i]!));
}

async function boot(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?e2e');
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  return errors;
}

const cam = (page: Page) => page.evaluate(() => window.__ripple!.getCameraState());

test('one-finger drag orbits the camera', async ({ page }) => {
  const errors = await boot(page);
  const before = await cam(page);
  const c = await canvasCenter(page);
  // Start well to the side of the character so the drag lands on empty space.
  const from = { x: c.x * 0.25, y: c.y * 0.5 };
  await touchDrag(page, from, { x: from.x + 200, y: from.y });
  await expect.poll(async () => Math.abs(azimuth(await cam(page)) - azimuth(before))).toBeGreaterThan(0.2);
  expect(errors).toEqual([]);
});

test('pinch out dollies the camera in', async ({ page }) => {
  const errors = await boot(page);
  const before = distance(await cam(page));
  const c = await canvasCenter(page);
  await pinch(page, { x: c.x, y: c.y * 0.5 }, 120, 320);
  await expect.poll(async () => distance(await cam(page))).toBeLessThan(before * 0.8);
  expect(errors).toEqual([]);
});

test('two-finger tap undoes, three-finger tap redoes', async ({ page }) => {
  const errors = await boot(page);
  await page.evaluate(() => window.__ripple!.rotateBone('char-1', 'head', [0, 0.3826834, 0, 0.9238795]));
  const headY = () => page.evaluate(() => window.__ripple!.getDoc().objects['char-1']!.pose.head?.[1] ?? 0);
  expect(await headY()).toBeCloseTo(0.3826834);
  await multiTap(page, 2);
  await expect.poll(headY).toBe(0);
  await multiTap(page, 3);
  await expect.poll(headY).toBeCloseTo(0.3826834);
  expect(errors).toEqual([]);
});

test('tap on a joint selects it, tap on empty space clears the selection', async ({ page }) => {
  const errors = await boot(page);
  const head = (await page.evaluate(() => window.__ripple!.jointScreenPoint('char-1', 'head')))!;
  await tap(page, head);
  await expect.poll(() => page.evaluate(() => window.__ripple!.getSelection())).toEqual({
    objectId: 'char-1',
    bone: 'head',
  });
  await tap(page, { x: 10, y: 10 });
  await expect.poll(() => page.evaluate(() => window.__ripple!.getSelection())).toBeNull();
  expect(errors).toEqual([]);
});

test('canvas blocks Safari gestures and the native context menu', async ({ page }) => {
  const errors = await boot(page);
  const r = await page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="viewport"] canvas') as HTMLCanvasElement;
    const cs = getComputedStyle(canvas);
    const ctx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    canvas.dispatchEvent(ctx);
    const dbl = new MouseEvent('dblclick', { bubbles: true, cancelable: true });
    canvas.dispatchEvent(dbl);
    return {
      touchAction: cs.touchAction,
      userSelect: cs.userSelect,
      overscroll: cs.overscrollBehavior,
      ctxPrevented: ctx.defaultPrevented,
      dblPrevented: dbl.defaultPrevented,
    };
  });
  expect(r).toEqual({ touchAction: 'none', userSelect: 'none', overscroll: 'none', ctxPrevented: true, dblPrevented: true });
  expect(errors).toEqual([]);
});

test('camera survives reload', async ({ page }) => {
  const errors = await boot(page);
  const c = await canvasCenter(page);
  const from = { x: c.x * 0.25, y: c.y * 0.5 };
  await touchDrag(page, from, { x: from.x + 150, y: from.y });
  await expect.poll(async () => Math.abs(azimuth(await cam(page)))).toBeGreaterThan(0.2);
  const saved = await cam(page);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForFunction(
    (az) =>
      new Promise<boolean>((resolve) => {
        const req = indexedDB.open('keyval-store');
        req.onsuccess = () => {
          const g = req.result.transaction('keyval').objectStore('keyval').get('ripplepose:autosave:v1');
          g.onsuccess = () => {
            const p = g.result?.camera?.position;
            resolve(!!p && Math.abs(Math.atan2(p[0] - g.result.camera.target[0], p[2] - g.result.camera.target[2]) - az) < 1e-6);
          };
          g.onerror = () => resolve(false);
        };
        req.onerror = () => resolve(false);
      }),
    azimuth(saved),
  );
  await page.reload();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  const after = await cam(page);
  expect(azimuth(after)).toBeCloseTo(azimuth(saved), 5);
  expect(errors).toEqual([]);
});

test('a lost touch pointerup does not wedge input or camera saving', async ({ page }) => {
  const errors = await boot(page);
  const before = await cam(page);
  const c = await canvasCenter(page);
  const from = { x: c.x * 0.25, y: c.y * 0.5 };
  // A finger goes down and moves, and its pointerup/pointercancel never arrives.
  await dispatchSteps(page, [
    { type: 'pointerdown', id: 5, pointerType: 'touch', ...from, frames: 1 },
    { type: 'pointermove', id: 5, pointerType: 'touch', x: from.x + 15, y: from.y, frames: 1 },
  ]);
  // The next (primary) touch drag must still orbit and the view must still be saved on its end.
  await touchDrag(page, from, { x: from.x + 200, y: from.y });
  await expect.poll(async () => Math.abs(azimuth(await cam(page)) - azimuth(before))).toBeGreaterThan(0.2);
  expect(errors).toEqual([]);
});

test('a lost mouse pointerup does not wedge input or camera saving', async ({ page }) => {
  const errors = await boot(page);
  const before = await cam(page);
  const c = await canvasCenter(page);
  const from = { x: c.x * 0.25, y: c.y * 0.5 };
  await dispatchSteps(page, [
    { type: 'pointerdown', id: 1, pointerType: 'mouse', ...from, frames: 1 },
    { type: 'pointermove', id: 1, pointerType: 'mouse', x: from.x + 15, y: from.y, frames: 1 },
  ]);
  await touchDrag(page, from, { x: from.x + 200, y: from.y }, 'mouse', 12, 1);
  await expect.poll(async () => Math.abs(azimuth(await cam(page)) - azimuth(before))).toBeGreaterThan(0.2);
  expect(errors).toEqual([]);
});
