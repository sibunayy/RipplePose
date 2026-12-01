import { test, expect, type Page } from '@playwright/test';
import type { Quat } from '../../src/doc/types';
import type { HumanBone } from '../../src/rig/humanBones';
import { dispatchSteps, multiTap, tap, type Pt, type Step } from './helpers/pointers';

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
  await page.waitForFunction(() => !!window.__ripple?.getJointScreenPoint('char-1', 'hips'));
  return errors;
}

async function selectJoint(page: Page, bone: HumanBone): Promise<GizmoScreen> {
  await page.evaluate((bone) => window.__ripple!.select({ objectId: 'char-1', bone }), bone);
  await page.waitForFunction(() => !!window.__ripple!.getGizmoScreen());
  return (await page.evaluate(() => window.__ripple!.getGizmoScreen()))!;
}

const pose = (page: Page, bone: HumanBone) =>
  page.evaluate((bone) => window.__ripple!.getDoc().objects['char-1']!.pose[bone] ?? null, bone) as Promise<Quat | null>;

/** Rotation angle between two orientations (rad). */
function angleBetween(a: Quat | null, b: Quat | null): number {
  const qa = a ?? [0, 0, 0, 1];
  const qb = b ?? [0, 0, 0, 1];
  // Stored quats need not be exactly unit length (the default pose is rounded).
  const dot = Math.abs(qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3]) / (Math.hypot(...qa) * Math.hypot(...qb));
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

/** Index of the ring point with the most clearance from every other ring, the view ring and the centre. */
function clearRingIndex(g: GizmoScreen, axis: Axis): number {
  const pts = g.axes[axis].screenPoints;
  const others = (['x', 'y', 'z'] as const).filter((a) => a !== axis);
  let best = 0;
  let bestClear = -Infinity;
  pts.forEach((p, i) => {
    const r = Math.hypot(p[0] - g.center[0], p[1] - g.center[1]);
    const clear = Math.min(...others.map((o) => distToPolyline(g.axes[o].screenPoints, p)), Math.abs(r - g.radius), r);
    if (clear > bestClear) (bestClear = clear), (best = i);
  });
  return best;
}

/** A drag that follows the ring polyline from a clear point, `span` samples along. */
function ringPath(g: GizmoScreen, axis: Axis, span = 8): Pt[] {
  const pts = g.axes[axis].screenPoints;
  const i0 = clearRingIndex(g, axis);
  return Array.from({ length: span + 1 }, (_, k) => {
    const p = pts[(i0 + k) % pts.length]!;
    return { x: p[0], y: p[1] };
  });
}

function dragSteps(path: Pt[], pointerType: 'pen' | 'touch', id: number, end: 'pointerup' | 'pointercancel' = 'pointerup'): Step[] {
  const steps: Step[] = [{ type: 'pointerdown', id, pointerType, ...path[0]!, frames: 1 }];
  for (const p of path.slice(1)) steps.push({ type: 'pointermove', id, pointerType, ...p, frames: 1 });
  steps.push({ type: end, id, pointerType, ...path[path.length - 1]!, frames: 1 });
  return steps;
}

test('pen drag on Y ring rotates leftUpperArm and is one undo step', async ({ page }) => {
  const errors = await boot(page);
  await page.evaluate(() => window.__ripple!.rotateBone('char-1', 'head', [0, 0.3826834, 0, 0.9238795]));
  const before = await pose(page, 'leftUpperArm');
  const g = await selectJoint(page, 'leftUpperArm');
  await dispatchSteps(page, dragSteps(ringPath(g, 'y'), 'pen', 3));
  const after = await pose(page, 'leftUpperArm');
  expect(angleBetween(before, after)).toBeGreaterThan(0.2);
  expect(await page.evaluate(() => window.__ripple!.getSelection())).toEqual({ objectId: 'char-1', bone: 'leftUpperArm' });

  await page.evaluate(() => window.__ripple!.undo());
  expect(angleBetween(await pose(page, 'leftUpperArm'), before)).toBeLessThan(1e-6);
  // One step only: the earlier head rotation is still there.
  expect((await pose(page, 'head'))?.[1]).toBeCloseTo(0.3826834);
  await page.evaluate(() => window.__ripple!.redo());
  expect(angleBetween(await pose(page, 'leftUpperArm'), after)).toBeLessThan(1e-6);
  expect(errors).toEqual([]);
});

test('cancelled rotate drag restores rotation and records nothing', async ({ page }) => {
  const errors = await boot(page);
  await page.evaluate(() => window.__ripple!.rotateBone('char-1', 'head', [0, 0.3826834, 0, 0.9238795]));
  const before = await pose(page, 'leftUpperArm');
  const g = await selectJoint(page, 'leftUpperArm');
  const path = ringPath(g, 'y');
  // Rotate part-way, then the OS cancels the pointer.
  await dispatchSteps(page, dragSteps(path, 'pen', 3).slice(0, -1));
  expect(angleBetween(before, await pose(page, 'leftUpperArm'))).toBeGreaterThan(0.1);
  await dispatchSteps(page, [{ type: 'pointercancel', id: 3, pointerType: 'pen', ...path[path.length - 1]!, frames: 1 }]);
  expect(angleBetween(before, await pose(page, 'leftUpperArm'))).toBeLessThan(1e-6);
  // Nothing recorded: the next undo takes back the head rotation from before the drag.
  await page.evaluate(() => window.__ripple!.undo());
  expect(await pose(page, 'head')).toBeNull();
  expect(angleBetween(before, await pose(page, 'leftUpperArm'))).toBeLessThan(1e-6);
  expect(errors).toEqual([]);
});

test('two-finger tap undoes a rotation', async ({ page }) => {
  const errors = await boot(page);
  const before = await pose(page, 'leftUpperArm');
  const g = await selectJoint(page, 'leftUpperArm');
  await dispatchSteps(page, dragSteps(ringPath(g, 'y', 10), 'touch', 7));
  await expect.poll(async () => angleBetween(before, await pose(page, 'leftUpperArm'))).toBeGreaterThan(0.2);
  await multiTap(page, 2, { x: 60, y: 60 });
  await expect.poll(async () => angleBetween(before, await pose(page, 'leftUpperArm'))).toBeLessThan(1e-6);
  expect(errors).toEqual([]);
});

test('a pen tap on a ring (zero movement) keeps the selection and records no history', async ({ page }) => {
  const errors = await boot(page);
  await page.evaluate(() => window.__ripple!.rotateBone('char-1', 'head', [0, 0.3826834, 0, 0.9238795]));
  const doc0 = await page.evaluate(() => JSON.stringify(window.__ripple!.getDoc()));
  const g = await selectJoint(page, 'leftUpperArm');
  const at = ringPath(g, 'x', 0)[0]!;
  await tap(page, at, 'pen');
  expect(await page.evaluate(() => JSON.stringify(window.__ripple!.getDoc()))).toBe(doc0);
  expect(await page.evaluate(() => window.__ripple!.getSelection())).toEqual({ objectId: 'char-1', bone: 'leftUpperArm' });
  await page.evaluate(() => window.__ripple!.undo());
  expect(await pose(page, 'head')).toBeNull();
  expect(errors).toEqual([]);
});

test('touch drag on the view ring starts smoothly from the touch-down point (no jump)', async ({ page }) => {
  const errors = await boot(page);
  await page.evaluate(() => window.__ripple!.setPosingSettings({ jointLimits: false }));
  const before = await pose(page, 'leftLowerArm');
  const g = await selectJoint(page, 'leftLowerArm');
  // A point on the view ring well clear of the axis rings.
  let phi = 0;
  let bestClear = -Infinity;
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * 2 * Math.PI;
    const p: V2 = [g.center[0] + g.radius * Math.cos(a), g.center[1] + g.radius * Math.sin(a)];
    const clear = Math.min(...(['x', 'y', 'z'] as const).map((o) => distToPolyline(g.axes[o].screenPoints, p)));
    const onScreen = p[0] > 30 && p[1] > 30;
    if (onScreen && clear > bestClear) (bestClear = clear), (phi = a);
  }
  const start = { x: g.center[0] + g.radius * Math.cos(phi), y: g.center[1] + g.radius * Math.sin(phi) };
  const tangent = { x: -Math.sin(phi), y: Math.cos(phi) };
  const along = (d: number) => ({ x: start.x + tangent.x * d, y: start.y + tangent.y * d });
  // Inside the 10 px slop nothing rotates; the first move past it applies the whole 12 px.
  await dispatchSteps(page, [
    { type: 'pointerdown', id: 9, pointerType: 'touch', ...start, frames: 1 },
    { type: 'pointermove', id: 9, pointerType: 'touch', ...along(4), frames: 1 },
    { type: 'pointermove', id: 9, pointerType: 'touch', ...along(8), frames: 1 },
  ]);
  expect(angleBetween(before, await pose(page, 'leftLowerArm'))).toBeLessThan(1e-9);
  await dispatchSteps(page, [{ type: 'pointermove', id: 9, pointerType: 'touch', ...along(12), frames: 1 }]);
  const first = angleBetween(before, await pose(page, 'leftLowerArm'));
  expect(first).toBeCloseTo(Math.atan2(12, g.radius), 2);
  await dispatchSteps(page, [
    { type: 'pointermove', id: 9, pointerType: 'touch', ...along(16), frames: 1 },
    { type: 'pointerup', id: 9, pointerType: 'touch', ...along(16), frames: 1 },
  ]);
  const second = angleBetween(before, await pose(page, 'leftLowerArm'));
  expect(second - first).toBeCloseTo(Math.atan2(16, g.radius) - Math.atan2(12, g.radius), 2);
  expect(errors).toEqual([]);
});

test('finger joints are hidden until the hand is selected; toes stay hidden', async ({ page }) => {
  const errors = await boot(page);
  const shown = (bone: string) =>
    page.evaluate((bone) => {
      const el = document.querySelector<SVGElement>(`[data-testid="joint-handles"] [data-bone="char-1:${bone}"]`);
      return !!el && el.style.display !== 'none';
    }, bone);
  await expect.poll(() => shown('leftLowerArm')).toBe(true);
  expect(await shown('leftIndexProximal')).toBe(false);
  expect(await shown('leftToes')).toBe(false);
  const hand = (await page.evaluate(() => window.__ripple!.getJointScreenPoint('char-1', 'leftHand')))!;
  await tap(page, hand, 'pen');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getSelection()?.bone)).toBe('leftHand');
  await expect.poll(() => shown('leftIndexProximal')).toBe(true);
  expect(await shown('rightIndexProximal')).toBe(false);
  expect(await shown('leftToes')).toBe(false);
  expect(errors).toEqual([]);
});

test('pen hover highlights the ring under the pencil without a button down', async ({ page }) => {
  const errors = await boot(page);
  const g = await selectJoint(page, 'leftUpperArm');
  const at = ringPath(g, 'z', 0)[0]!;
  const state = () =>
    page.evaluate(() => document.querySelector('[data-testid="rotate-gizmo"] [data-axis="z"]')?.getAttribute('data-state'));
  expect(await state()).toBe('idle');
  await dispatchSteps(page, [{ type: 'pointermove', id: 3, pointerType: 'pen', ...at, buttons: 0, frames: 2 }]);
  await expect.poll(state).toBe('hover');
  await dispatchSteps(page, [{ type: 'pointermove', id: 3, pointerType: 'pen', x: 5, y: 5, buttons: 0, frames: 2 }]);
  await expect.poll(state).toBe('idle');
  expect(errors).toEqual([]);
});

test('a jittery pen tap on a finger joint inside the gizmo selects it and rotates nothing', async ({ page }) => {
  const errors = await boot(page);
  await page.evaluate(() => window.__ripple!.rotateBone('char-1', 'head', [0, 0.3826834, 0, 0.9238795]));
  const g = await selectJoint(page, 'leftHand');
  const doc0 = await page.evaluate(() => JSON.stringify(window.__ripple!.getDoc()));
  const fingers = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'].flatMap((f) =>
    (f === 'Thumb' ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal']).map((k) => `left${f}${k}` as HumanBone),
  );
  const pts = await page.evaluate(
    (bones) => bones.map((b) => ({ b, p: window.__ripple!.getJointScreenPoint('char-1', b) })),
    fingers,
  );
  // The finger joint inside the disc that is furthest from every axis ring. (With this rig the
  // forearm-space X ring lies edge-on along the hand, so the tap may land on that ring's band
  // instead of the bare disc: either way jitter must not rotate anything, and the tap selects.)
  const ringClear = (p: { x: number; y: number }) =>
    Math.min(...(['x', 'y', 'z'] as const).map((a) => distToPolyline(g.axes[a].screenPoints, [p.x, p.y])));
  const target = pts
    .filter(({ p }) => p && Math.hypot(p.x - g.center[0], p.y - g.center[1]) < g.radius - 24)
    .sort((m, n) => ringClear(n.p!) - ringClear(m.p!))[0];
  expect(target, 'a finger joint inside the gizmo disc').toBeTruthy();
  const { p } = target!;
  await dispatchSteps(page, [
    { type: 'pointerdown', id: 3, pointerType: 'pen', x: p!.x, y: p!.y },
    { type: 'pointermove', id: 3, pointerType: 'pen', x: p!.x + 1, y: p!.y },
    { type: 'pointermove', id: 3, pointerType: 'pen', x: p!.x + 2, y: p!.y + 1 },
    { type: 'pointerup', id: 3, pointerType: 'pen', x: p!.x + 2, y: p!.y + 1, frames: 1 },
  ]);
  // Finger joints overlap at this zoom, so whichever finger is nearest wins; it must be a finger.
  await expect.poll(() => page.evaluate(() => window.__ripple!.getSelection()?.bone)).not.toBe('leftHand');
  expect(fingers).toContain((await page.evaluate(() => window.__ripple!.getSelection()))!.bone);
  expect(await page.evaluate(() => JSON.stringify(window.__ripple!.getDoc()))).toBe(doc0);
  await page.evaluate(() => window.__ripple!.undo());
  expect(await pose(page, 'head')).toBeNull();
  expect(errors).toEqual([]);
});

test('a jittery pen tap on the free disc over the selected joint rotates nothing', async ({ page }) => {
  const errors = await boot(page);
  await page.evaluate(() => window.__ripple!.rotateBone('char-1', 'head', [0, 0.3826834, 0, 0.9238795]));
  const g = await selectJoint(page, 'leftLowerArm');
  const doc0 = await page.evaluate(() => JSON.stringify(window.__ripple!.getDoc()));
  const [cx, cy] = g.center;
  await dispatchSteps(page, [
    { type: 'pointerdown', id: 3, pointerType: 'pen', x: cx, y: cy },
    { type: 'pointermove', id: 3, pointerType: 'pen', x: cx + 2, y: cy - 1 },
    { type: 'pointerup', id: 3, pointerType: 'pen', x: cx + 2, y: cy - 1, frames: 1 },
  ]);
  expect(await page.evaluate(() => JSON.stringify(window.__ripple!.getDoc()))).toBe(doc0);
  expect(await page.evaluate(() => window.__ripple!.getSelection())).toEqual({ objectId: 'char-1', bone: 'leftLowerArm' });
  await page.evaluate(() => window.__ripple!.undo());
  expect(await pose(page, 'head')).toBeNull();
  expect(errors).toEqual([]);
});

test('clockwise drag on the view ring turns the forearm clockwise on screen', async ({ page }) => {
  const errors = await boot(page);
  await page.evaluate(() => window.__ripple!.setPosingSettings({ jointLimits: false }));
  const g = await selectJoint(page, 'leftLowerArm');
  const hand0 = (await page.evaluate(() => window.__ripple!.getJointScreenPoint('char-1', 'leftHand')))!;
  const [cx, cy] = g.center;
  // Quarter of the view ring from the top, clockwise on screen (towards the right).
  const path: Pt[] = Array.from({ length: 10 }, (_, k) => {
    const a = -Math.PI / 2 + (k / 9) * (Math.PI / 4);
    return { x: cx + g.radius * Math.cos(a), y: cy + g.radius * Math.sin(a) };
  });
  await dispatchSteps(page, dragSteps(path, 'pen', 3));
  await page.waitForTimeout(100);
  const hand1 = (await page.evaluate(() => window.__ripple!.getJointScreenPoint('char-1', 'leftHand')))!;
  const a0 = Math.atan2(hand0.y - cy, hand0.x - cx);
  const a1 = Math.atan2(hand1.y - cy, hand1.x - cx);
  let d = a1 - a0;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  // y-down screen: positive = clockwise; the drag swept π/4.
  expect(d).toBeGreaterThan(0.5);
  expect(d).toBeLessThan(1.1);
  expect(errors).toEqual([]);
});
