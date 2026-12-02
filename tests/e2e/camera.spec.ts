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
  const headY = () => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.pose.head?.[1] ?? 0);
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

// ---------------------------------------------------------------------------
// Phase 4 — Light & Camera
// ---------------------------------------------------------------------------

async function settled(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
}

async function waitFrames(page: Page, count = 2) {
  await page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        let i = 0;
        const step = () => (++i >= n ? resolve() : requestAnimationFrame(step));
        requestAnimationFrame(step);
      }),
    count,
  );
}

async function openStudioCamera(page: Page) {
  const studioTab = page.getByTestId('tab-studio');
  if (!(await studioTab.isVisible())) {
    await page.getByRole('button', { name: 'Body', exact: true }).click();
    await expect(studioTab).toBeVisible();
  }
  if ((await studioTab.getAttribute('aria-selected')) !== 'true') {
    await studioTab.scrollIntoViewIfNeeded();
    await studioTab.click();
    await expect(studioTab).toHaveAttribute('aria-selected', 'true');
  }
  const camSubtab = page.getByTestId('studio-subtab-camera');
  await expect(camSubtab).toBeVisible();
  if ((await camSubtab.getAttribute('aria-selected')) !== 'true') {
    await camSubtab.click();
    await expect(camSubtab).toHaveAttribute('aria-selected', 'true');
  }
  await expect(page.getByTestId('camera-panel')).toBeVisible();
  await settled(page);
}

async function closeSheetIfCompact(page: Page) {
  const closeBtn = page.getByRole('button', { name: 'Close sheet' });
  if (await closeBtn.isVisible()) {
    await closeBtn.click();
    await settled(page);
  }
}

test('focal length (14-200mm) and orthographic projection', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const errors = await boot(page);
  await openStudioCamera(page);

  const chip85 = page.getByTestId('focal-chip-85');
  await chip85.scrollIntoViewIfNeeded();
  await chip85.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCameraState().focalLengthMm)).toBe(85);

  const chip24 = page.getByTestId('focal-chip-24');
  await chip24.scrollIntoViewIfNeeded();
  await chip24.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCameraState().focalLengthMm)).toBe(24);

  const orthoBtn = page.getByTestId('proj-orthographic');
  await orthoBtn.scrollIntoViewIfNeeded();
  await orthoBtn.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCameraState().projection)).toBe('orthographic');

  const orthoBefore = await page.evaluate(() => window.__ripple!.getCameraState().orthoHeight);
  await closeSheetIfCompact(page);

  if (testInfo.project.use.hasTouch) {
    // Mobile WebKit has no mouse.wheel; pinch in to zoom out and increase orthoHeight.
    const c = await canvasCenter(page);
    await pinch(page, { x: c.x, y: c.y * 0.5 }, 240, 100);
  } else {
    const box = (await page.locator('[data-testid="viewport"] canvas').boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.5);
    await page.mouse.wheel(0, 240);
  }
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getCameraState().orthoHeight))
    .toBeGreaterThan(orthoBefore);

  await openStudioCamera(page);
  const perspBtn = page.getByTestId('proj-perspective');
  await perspBtn.scrollIntoViewIfNeeded();
  await perspBtn.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCameraState().projection)).toBe('perspective');

  expect(errors).toEqual([]);
});

test('viewfinder aspect ratios and 5 composition overlays including live horizon', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await boot(page);
  await openStudioCamera(page);

  const parseViewfinder = async () => {
    const raw = await page.getByTestId('viewfinder-frame').getAttribute('data-rect');
    expect(raw).toBeTruthy();
    const [x, y, w, h] = raw!.split(',').map(Number);
    return { x: x!, y: y!, w: w!, h: h!, ratio: w! / h! };
  };

  const p169 = page.getByTestId('frame-preset-16:9');
  await p169.scrollIntoViewIfNeeded();
  await p169.click();
  await expect(page.getByTestId('viewfinder-frame')).toBeVisible();
  expect((await parseViewfinder()).ratio).toBeCloseTo(16 / 9, 1);

  const pA4 = page.getByTestId('frame-preset-a4-portrait');
  await pA4.scrollIntoViewIfNeeded();
  await pA4.click();
  expect((await parseViewfinder()).ratio).toBeCloseTo(210 / 297, 1);

  const p11 = page.getByTestId('frame-preset-1:1');
  await p11.scrollIntoViewIfNeeded();
  await p11.click();
  expect((await parseViewfinder()).ratio).toBeCloseTo(1, 1);

  const pCustom = page.getByTestId('frame-preset-custom');
  await pCustom.scrollIntoViewIfNeeded();
  await pCustom.click();
  const wInput = page.getByTestId('frame-custom-w');
  const hInput = page.getByTestId('frame-custom-h');
  await wInput.scrollIntoViewIfNeeded();
  await wInput.fill('1200');
  await hInput.fill('1600');
  await hInput.press('Enter');
  await expect.poll(async () => (await parseViewfinder()).ratio).toBeCloseTo(1200 / 1600, 1);

  for (const key of ['thirds', 'golden', 'center', 'safe', 'horizon'] as const) {
    const toggle = page.getByTestId(`overlay-toggle-${key}`);
    await toggle.scrollIntoViewIfNeeded();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId(`overlay-${key}`)).toBeVisible();
  }

  const vf = await parseViewfinder();
  for (const key of ['thirds', 'golden', 'center', 'safe'] as const) {
    const b = (await page.getByTestId(`overlay-${key}`).boundingBox())!;
    const cBox = (await page.locator('[data-testid="viewport"] canvas').boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(cBox.x + vf.x - 4);
    expect(b.y).toBeGreaterThanOrEqual(cBox.y + vf.y - 4);
    expect(b.x + b.width).toBeLessThanOrEqual(cBox.x + vf.x + vf.w + 4);
    expect(b.y + b.height).toBeLessThanOrEqual(cBox.y + vf.y + vf.h + 4);
  }

  // Close sheet if compact so vertical orbit is unobstructed, then verify live horizon line Y moves.
  await closeSheetIfCompact(page);
  await waitFrames(page, 2);
  const horizonYBefore = await page
    .locator('[data-testid="overlay-horizon"] line')
    .first()
    .getAttribute('y1');

  const c = await canvasCenter(page);
  const from = { x: c.x * 0.25, y: c.y * 0.5 };
  await touchDrag(page, from, { x: from.x, y: from.y + 160 });
  await waitFrames(page, 2);

  await expect
    .poll(() => page.locator('[data-testid="overlay-horizon"] line').first().getAttribute('y1'))
    .not.toBe(horizonYBefore);

  expect(errors).toEqual([]);
});

test('camera bookmarks and free vs shot camera', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await boot(page);
  await openStudioCamera(page);

  const saveBtn = page.getByTestId('btn-save-bookmark');
  await saveBtn.scrollIntoViewIfNeeded();
  await saveBtn.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCameraState().bookmarks.length)).toBe(1);
  const pos1 = await page.evaluate(() => window.__ripple!.getCameraState().position);
  const bm1Id = await page.evaluate(() => window.__ripple!.getCameraState().bookmarks[0]!.id);

  // Orbit away, then save Bookmark 2.
  await closeSheetIfCompact(page);
  const c = await canvasCenter(page);
  const from = { x: c.x * 0.25, y: c.y * 0.5 };
  await touchDrag(page, from, { x: from.x + 180, y: from.y });
  await expect.poll(async () => (await cam(page)).position[0]).not.toBeCloseTo(pos1[0], 2);

  await openStudioCamera(page);
  await saveBtn.scrollIntoViewIfNeeded();
  await saveBtn.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCameraState().bookmarks.length)).toBe(2);

  // Click Bookmark 1 and verify Shot Camera restores Bookmark 1's position.
  const bm1Jump = page.getByTestId(`bookmark-row-${bm1Id}`).locator('.bookmark-jump-btn');
  await bm1Jump.scrollIntoViewIfNeeded();
  await bm1Jump.click();
  await expect.poll(async () => (await cam(page)).position[0]).toBeCloseTo(pos1[0], 2);
  await expect.poll(async () => (await cam(page)).position[2]).toBeCloseTo(pos1[2], 2);

  // Switch to Free Camera, orbit freely, verify Shot Camera position is unchanged, then return to Shot.
  const freeBtn = page.getByTestId('camera-mode-free');
  await freeBtn.scrollIntoViewIfNeeded();
  await freeBtn.click();
  await expect(page.getByTestId('banner-free-camera')).toBeVisible();

  const shotBeforeFree = await cam(page);
  await closeSheetIfCompact(page);
  await touchDrag(page, from, { x: from.x + 160, y: from.y - 40 });
  await waitFrames(page, 2);
  expect(await cam(page)).toEqual(shotBeforeFree);

  await page.getByTestId('btn-back-to-shot').click();
  await expect(page.getByTestId('banner-free-camera')).toBeHidden();
  expect(await cam(page)).toEqual(shotBeforeFree);

  expect(errors).toEqual([]);
});

test('depth of field, tap-to-focus, and WebGL context loss recovery with HDRI + DOF', async ({ page }) => {
  test.setTimeout(150_000);
  const errors = await boot(page);

  await page.evaluate(() => {
    window.__ripple!.setQuality('medium');
    window.__ripple!.setHdri({ id: 'studio', intensity: 0.5, showBackground: true });
  });

  await openStudioCamera(page);
  const dofToggle = page.getByTestId('toggle-dof');
  await dofToggle.scrollIntoViewIfNeeded();
  await dofToggle.click();
  await expect(dofToggle).toHaveAttribute('aria-checked', 'true');

  const tapFocusBtn = page.getByTestId('btn-tap-focus');
  await tapFocusBtn.scrollIntoViewIfNeeded();
  await tapFocusBtn.click();
  await expect(page.getByTestId('banner-tap-focus')).toBeVisible();

  await closeSheetIfCompact(page);
  const chest =
    (await page.evaluate(() => window.__ripple!.jointScreenPoint('char-1', 'chest'))) ??
    (await page.evaluate(() => window.__ripple!.jointScreenPoint('char-1', 'hips')))!;
  expect(chest).toBeTruthy();

  await tap(page, chest);
  await expect(page.getByTestId('banner-tap-focus')).toBeHidden();

  const focusDist = await page.evaluate(() => window.__ripple!.getCameraState().dof.focusDistance);
  expect(focusDist).toBeGreaterThanOrEqual(1.0);
  expect(focusDist).toBeLessThanOrEqual(6.0);

  // Trigger WebGL context loss & restore while HDRI + DOF are active.
  await page.evaluate(() => window.__ripple!.loseContext());
  const overlay = page.getByRole('status').filter({ hasText: 'Restoring view…' });
  await expect(overlay).toBeVisible();
  await page.evaluate(() => window.__ripple!.restoreContext());
  await expect(overlay).toBeHidden();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.countPaintedPixels()), { timeout: 30_000 })
    .toBeGreaterThan(200);

  expect(errors).toEqual([]);
});

test('autosave v4 persistence and v3 to v4 migration on load', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = await boot(page);

  // Part A: v4 persistence (lighting preset + focal length + bookmark).
  await page.evaluate(() => {
    window.__ripple!.setLightingPreset('neon');
    window.__ripple!.setFocalLength(85);
  });
  await openStudioCamera(page);
  const saveBtn = page.getByTestId('btn-save-bookmark');
  await saveBtn.scrollIntoViewIfNeeded();
  await saveBtn.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCameraState().bookmarks.length)).toBe(1);

  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForFunction(
    () =>
      new Promise<boolean>((resolve) => {
        const req = indexedDB.open('keyval-store');
        req.onsuccess = () => {
          const g = req.result.transaction('keyval').objectStore('keyval').get('ripplepose:autosave:v1');
          g.onsuccess = () =>
            resolve(
              g.result?.lighting?.preset === 'neon' &&
                g.result?.camera?.focalLengthMm === 85 &&
                g.result?.camera?.bookmarks?.length === 1,
            );
          g.onerror = () => resolve(false);
        };
        req.onerror = () => resolve(false);
      }),
  );

  await page.reload();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  expect(await page.evaluate(() => window.__ripple!.getLighting().preset)).toBe('neon');
  expect(await page.evaluate(() => window.__ripple!.getCameraState().focalLengthMm)).toBe(85);
  expect(await page.evaluate(() => window.__ripple!.getCameraState().bookmarks.length)).toBe(1);

  // Part B: seed a v3 SceneDoc (with fovDeg: 40, no lighting field) and verify v3 -> v4 -> v5 -> v6 migration.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const current = window.__ripple!.getDoc();
        const v3Doc = {
          schemaVersion: 3,
          order: current.order,
          objects: current.objects,
          camera: {
            position: [0, 1.4, 3.2],
            target: [0, 0.9, 0],
            fovDeg: 40,
          },
          posing: current.posing,
          environment: 'studio',
          grid: true,
        };
        const req = indexedDB.open('keyval-store');
        req.onsuccess = () => {
          const tx = req.result.transaction('keyval', 'readwrite');
          tx.objectStore('keyval').put(v3Doc, 'ripplepose:autosave:v1');
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
  );

  await page.reload();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));

  const migrated = await page.evaluate(() => window.__ripple!.getDoc());
  expect(migrated.schemaVersion).toBe(6);
  expect(Math.round(migrated.camera.focalLengthMm)).toBe(33);
  expect(migrated.lighting.preset).toBe('studio-3point');
  expect(errors).toEqual([]);
});
