import { test, expect, type Page } from '@playwright/test';
import type { AnimalObject, EnvironmentId, PropKind, Quat } from '../../src/doc/types';
import { dispatchSteps, type Pt, type Step } from './helpers/pointers';

test.describe.configure({ timeout: 90_000 });

type V2 = [number, number];
type Axis = 'x' | 'y' | 'z';
interface GizmoScreen {
  center: V2;
  radius: number;
  axes: Record<Axis, { screenPoints: V2[] }>;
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

async function openSceneTab(page: Page) {
  const tabBtn = page.getByTestId('tab-scene');
  if (!(await tabBtn.isVisible())) {
    await page.getByRole('button', { name: 'Body', exact: true }).click();
    await expect(tabBtn).toBeVisible();
  }
  if ((await tabBtn.getAttribute('aria-selected')) !== 'true') {
    await tabBtn.scrollIntoViewIfNeeded();
    await tabBtn.click();
    await expect(tabBtn).toHaveAttribute('aria-selected', 'true');
  }
  await expect(page.getByTestId('scene-panel')).toBeVisible();
  await settled(page);
}

async function closeSheetIfCompact(page: Page) {
  const closeBtn = page.getByRole('button', { name: 'Close sheet' });
  if (await closeBtn.isVisible()) {
    await closeBtn.click();
    await settled(page);
  }
}

function angleBetween(a: Quat | undefined | null, b: Quat | undefined | null): number {
  const qa = a ?? [0, 0, 0, 1];
  const qb = b ?? [0, 0, 0, 1];
  const dot =
    Math.abs(qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3]) /
    (Math.hypot(...qa) * Math.hypot(...qb));
  return 2 * Math.acos(Math.min(1, dot));
}

function distToPolyline(pts: V2[], p: V2): number {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return best;
}

function clearRingIndex(g: GizmoScreen, axis: Axis): number {
  const pts = g.axes[axis].screenPoints;
  const others = (['x', 'y', 'z'] as const).filter((a) => a !== axis);
  let best = 0;
  let bestClear = -Infinity;
  pts.forEach((p, i) => {
    const r = Math.hypot(p[0] - g.center[0], p[1] - g.center[1]);
    const clear = Math.min(...others.map((o) => distToPolyline(g.axes[o].screenPoints, p)), Math.abs(r - g.radius), r);
    if (clear > bestClear) {
      bestClear = clear;
      best = i;
    }
  });
  return best;
}

function ringPath(g: GizmoScreen, axis: Axis, span = 8): Pt[] {
  const pts = g.axes[axis].screenPoints;
  const i0 = clearRingIndex(g, axis);
  return Array.from({ length: span + 1 }, (_, k) => {
    const p = pts[(i0 + k) % pts.length]!;
    return { x: p[0], y: p[1] };
  });
}

function dragSteps(path: Pt[], pointerType: 'pen' | 'touch', id: number): Step[] {
  const steps: Step[] = [{ type: 'pointerdown', id, pointerType, ...path[0]!, frames: 1 }];
  for (const p of path.slice(1)) steps.push({ type: 'pointermove', id, pointerType, ...p, frames: 1 });
  steps.push({ type: 'pointerup', id, pointerType, ...path[path.length - 1]!, frames: 1 });
  return steps;
}

test('switch backdrops and grid toggle (camera stays put, persists across reload)', async ({ page }) => {
  const errors = await boot(page);
  const initialCam = await page.evaluate(() => window.__ripple!.getCameraState());

  await openSceneTab(page);

  for (const env of ['room', 'forest', 'rooftop', 'none', 'grid', 'studio'] as const satisfies readonly EnvironmentId[]) {
    const btn = page.getByTestId(`env-btn-${env}`);
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => window.__ripple!.getDoc().environment)).toBe(env);
    expect(await page.evaluate(() => window.__ripple!.getCameraState())).toEqual(initialCam);
    await waitFrames(page, 2);
    // Only sample the expensive GPU readback on representative backdrops to keep this test fast.
    if (env === 'room' || env === 'forest') {
      expect(await page.evaluate(() => window.__ripple!.countPaintedPixels())).toBeGreaterThan(0);
    }
  }

  const cafeBtn = page.getByTestId('env-btn-cafe');
  await cafeBtn.scrollIntoViewIfNeeded();
  await cafeBtn.click();
  await expect(cafeBtn).toHaveAttribute('aria-pressed', 'true');

  const gridToggle = page.getByTestId('grid-toggle');
  await gridToggle.scrollIntoViewIfNeeded();
  await expect(gridToggle).toHaveAttribute('aria-checked', 'true');
  await gridToggle.click();
  await expect(gridToggle).toHaveAttribute('aria-checked', 'false');

  expect(await page.evaluate(() => window.__ripple!.getDoc().environment)).toBe('cafe');
  expect(await page.evaluate(() => window.__ripple!.getDoc().grid)).toBe(false);

  // Flush autosave and verify backdrop + grid survive reload.
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForFunction(
    () =>
      new Promise<boolean>((resolve) => {
        const req = indexedDB.open('keyval-store');
        req.onsuccess = () => {
          const g = req.result.transaction('keyval').objectStore('keyval').get('ripplepose:autosave:v1');
          g.onsuccess = () => resolve(g.result?.environment === 'cafe' && g.result?.grid === false);
          g.onerror = () => resolve(false);
        };
        req.onerror = () => resolve(false);
      }),
  );

  await page.reload();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  expect(await page.evaluate(() => window.__ripple!.getDoc().environment)).toBe('cafe');
  expect(await page.evaluate(() => window.__ripple!.getDoc().grid)).toBe(false);
  expect(errors).toEqual([]);
});

test('rigged animals: bird Perched vs Wings Spread and cat FK bone posing', async ({ page }) => {
  const errors = await boot(page);
  await openSceneTab(page);

  const animalsTab = page.getByTestId('add-tab-animals');
  await animalsTab.scrollIntoViewIfNeeded();
  await animalsTab.click();
  await expect(animalsTab).toHaveAttribute('aria-selected', 'true');

  const addBird = page.getByTestId('add-animal-bird');
  await addBird.scrollIntoViewIfNeeded();
  await addBird.click();

  const birdId = await page.evaluate(() => {
    const doc = window.__ripple!.getDoc();
    return doc.order.find((id) => {
      const o = doc.objects[id];
      return o?.kind === 'animal' && o.species === 'bird';
    });
  });
  expect(birdId).toBeTruthy();

  const perchedBtn = page.getByTestId('animal-preset-perched');
  await perchedBtn.scrollIntoViewIfNeeded();
  await perchedBtn.click();
  const perchedPose = await page.evaluate(
    (id) => (window.__ripple!.getDoc().objects[id] as AnimalObject).pose,
    birdId!,
  );
  expect(perchedPose.leftWingInner).toBeTruthy();
  expect(perchedPose.rightWingInner).toBeTruthy();

  const wingsSpreadBtn = page.getByTestId('animal-preset-wings-spread');
  await wingsSpreadBtn.scrollIntoViewIfNeeded();
  await wingsSpreadBtn.click();
  const spreadPose = await page.evaluate(
    (id) => (window.__ripple!.getDoc().objects[id] as AnimalObject).pose,
    birdId!,
  );
  expect(spreadPose.leftWingInner).toBeTruthy();
  expect(spreadPose.rightWingInner).toBeTruthy();
  expect(angleBetween(perchedPose.leftWingInner, spreadPose.leftWingInner)).toBeGreaterThan(0.5);
  expect(angleBetween(perchedPose.rightWingInner, spreadPose.rightWingInner)).toBeGreaterThan(0.5);

  // Undo 1 step restores Perched, 1 more restores neutral rest stance.
  await page.evaluate(() => window.__ripple!.undo());
  const afterUndo1 = await page.evaluate(
    (id) => (window.__ripple!.getDoc().objects[id] as AnimalObject).pose,
    birdId!,
  );
  expect(angleBetween(afterUndo1.leftWingInner, perchedPose.leftWingInner)).toBeLessThan(1e-5);

  await page.evaluate(() => window.__ripple!.undo());
  const afterUndo2 = await page.evaluate(
    (id) => (window.__ripple!.getDoc().objects[id] as AnimalObject).pose,
    birdId!,
  );
  expect(afterUndo2.leftWingInner).toBeUndefined();

  // Add cat, frame it so all joints & gizmo sit comfortably on screen, and pose via RotateGizmo.
  const addCat = page.getByTestId('add-animal-cat');
  await addCat.scrollIntoViewIfNeeded();
  await addCat.click();

  const catId = await page.evaluate(() => {
    const doc = window.__ripple!.getDoc();
    return doc.order.find((id) => {
      const o = doc.objects[id];
      return o?.kind === 'animal' && o.species === 'cat';
    });
  });
  expect(catId).toBeTruthy();

  await closeSheetIfCompact(page);
  await page.waitForFunction((id) => !!window.__ripple!.getAnimalJointScreenPoint(id, 'head'), catId!);

  // Frame the active cat so its joints are centered even on narrow portrait viewports.
  await page.getByRole('button', { name: 'Frame character', exact: true }).click();
  await page.waitForTimeout(350);
  await waitFrames(page, 2);

  const headPt = (await page.evaluate((id) => window.__ripple!.getAnimalJointScreenPoint(id, 'head'), catId!))!;
  const canvasBox = (await page.locator('[data-testid="viewport"] canvas').boundingBox())!;
  expect(headPt).toBeTruthy();
  expect(headPt.x).toBeGreaterThan(0);
  expect(headPt.y).toBeGreaterThan(0);
  expect(headPt.x).toBeLessThan(canvasBox.width);
  expect(headPt.y).toBeLessThan(canvasBox.height);

  await page.evaluate((id) => window.__ripple!.select({ objectId: id, bone: 'head' }), catId!);
  await page.waitForFunction(() => !!window.__ripple!.getGizmoScreen());
  const gizmo = (await page.evaluate(() => window.__ripple!.getGizmoScreen()))!;

  const beforeHead = await page.evaluate(
    (id) => (window.__ripple!.getDoc().objects[id] as AnimalObject).pose.head ?? null,
    catId!,
  );
  await dispatchSteps(page, dragSteps(ringPath(gizmo, 'y', 8), 'pen', 9));
  const afterHead = await page.evaluate(
    (id) => (window.__ripple!.getDoc().objects[id] as AnimalObject).pose.head ?? null,
    catId!,
  );
  expect(angleBetween(beforeHead, afterHead)).toBeGreaterThan(0.15);

  await page.evaluate(() => window.__ripple!.undo());
  const undoneHead = await page.evaluate(
    (id) => (window.__ripple!.getDoc().objects[id] as AnimalObject).pose.head ?? null,
    catId!,
  );
  expect(angleBetween(beforeHead, undoneHead)).toBeLessThan(1e-5);
  expect(errors).toEqual([]);
});

test('outliner rename, duplicate, group, ungroup, delete and 3 characters + 10 props perf sanity', async ({
  page,
}) => {
  const errors = await boot(page);

  let dialogSeen = false;
  page.on('dialog', (d) => {
    dialogSeen = true;
    void d.dismiss();
  });

  const cupId = (await page.evaluate(() => window.__ripple!.addProp('cup')))!;
  expect(cupId).toBeTruthy();
  await openSceneTab(page);

  // Inline rename (no window.prompt) in 1 undo step.
  const selectCup = page.getByTestId(`outliner-select-${cupId}`);
  await selectCup.scrollIntoViewIfNeeded();
  await selectCup.click();

  const renameBtn = page.getByTestId('outliner-rename-btn');
  await renameBtn.scrollIntoViewIfNeeded();
  await renameBtn.click();

  const renameInput = page.getByTestId('outliner-rename-input');
  await expect(renameInput).toBeVisible();
  await renameInput.fill('Hero Goblet');
  await page.getByTestId('outliner-rename-save-btn').click();
  expect(dialogSeen).toBe(false);

  expect(await page.evaluate((id) => window.__ripple!.getDoc().objects[id]?.name, cupId)).toBe('Hero Goblet');
  await expect(page.getByTestId(`outliner-row-${cupId}`)).toContainText('Hero Goblet');

  await page.evaluate(() => window.__ripple!.undo());
  expect(await page.evaluate((id) => window.__ripple!.getDoc().objects[id]?.name, cupId)).toBe('Cup');
  await page.evaluate(() => window.__ripple!.redo());
  expect(await page.evaluate((id) => window.__ripple!.getDoc().objects[id]?.name, cupId)).toBe('Hero Goblet');

  // Duplicate -> Group -> Ungroup -> Delete.
  const dupBtn = page.getByTestId('outliner-duplicate-btn');
  await dupBtn.scrollIntoViewIfNeeded();
  await dupBtn.click();

  const dupId = await page.evaluate(
    (origId) =>
      window.__ripple!.getDoc().order.find((id) => id !== origId && window.__ripple!.getDoc().objects[id]?.kind === 'prop'),
    cupId,
  );
  expect(dupId).toBeTruthy();

  await page.getByTestId(`outliner-check-${cupId}`).click();
  await page.getByTestId(`outliner-check-${dupId!}`).click();
  const groupBtn = page.getByTestId('outliner-group-btn');
  await expect(groupBtn).toBeEnabled();
  await groupBtn.click();

  const rowsGrouped = await page.evaluate(() => window.__ripple!.getOutlinerRows());
  const groupRow = rowsGrouped.find((r) => r.kind === 'group');
  expect(groupRow).toBeTruthy();
  expect(rowsGrouped.find((r) => r.id === cupId)?.depth).toBe(1);
  expect(rowsGrouped.find((r) => r.id === dupId!)?.depth).toBe(1);

  const ungroupBtn = page.getByTestId('outliner-ungroup-btn');
  await expect(ungroupBtn).toBeVisible();
  await ungroupBtn.click();

  const rowsUngrouped = await page.evaluate(() => window.__ripple!.getOutlinerRows());
  expect(rowsUngrouped.some((r) => r.kind === 'group')).toBe(false);
  expect(rowsUngrouped.find((r) => r.id === cupId)?.depth).toBe(0);
  expect(rowsUngrouped.find((r) => r.id === dupId!)?.depth).toBe(0);

  await page.getByTestId(`outliner-select-${dupId!}`).click();
  const deleteBtn = page.getByTestId('outliner-delete-btn');
  await deleteBtn.scrollIntoViewIfNeeded();
  await deleteBtn.click();
  expect(await page.evaluate((id) => !!window.__ripple!.getDoc().objects[id], dupId!)).toBe(false);

  // 3 characters + 10 props perf sanity.
  const propKinds: PropKind[] = [
    'cube',
    'sphere',
    'cylinder',
    'cone',
    'chair',
    'table',
    'stool',
    'book',
    'hat',
    'shield',
  ];
  await page.evaluate((kinds) => {
    window.__ripple!.addCharacter();
    window.__ripple!.addCharacter();
    kinds.forEach((k, idx) => {
      window.__ripple!.addProp(k, [(idx - 4.5) * 0.5, 0, -1.2]);
    });
  }, propKinds);

  await waitFrames(page, 3);
  const summary = await page.evaluate(() => {
    const doc = window.__ripple!.getDoc();
    const objs = Object.values(doc.objects);
    return {
      chars: objs.filter((o) => o.kind === 'character').length,
      props: objs.filter((o) => o.kind === 'prop').length,
      painted: window.__ripple!.countPaintedPixels(),
      info: window.__ripple!.getRendererInfo(),
    };
  });

  expect(summary.chars).toBe(3);
  expect(summary.props).toBeGreaterThanOrEqual(10);
  expect(summary.painted).toBeGreaterThan(0);
  expect(Number.isFinite(summary.info.calls)).toBe(true);
  expect(summary.info.calls).toBeGreaterThan(0);
  expect(Number.isFinite(summary.info.geometries)).toBe(true);
  expect(summary.info.geometries).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
