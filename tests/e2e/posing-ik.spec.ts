import { test, expect, type Page } from '@playwright/test';
import { RELAXED_POSE } from '../../src/doc/defaults';
import type { Quat } from '../../src/doc/types';
import type { HumanBone } from '../../src/rig/humanBones';
import { dispatchSteps, multiTap, touchDrag, type Step } from './helpers/pointers';

test.describe.configure({ timeout: 60_000 });

async function boot(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?e2e');
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple?.getIkHandlePoint('char-1', 'leftHand'));
  return errors;
}

async function settled(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
}

async function openTab(page: Page, tab: 'pose' | 'hands' | 'library' | 'body') {
  const tabBtn = page.getByTestId(`tab-${tab}`);
  if (!(await tabBtn.isVisible())) {
    await page.getByRole('button', { name: 'Body', exact: true }).click();
    await expect(tabBtn).toBeVisible();
  }
  if ((await tabBtn.getAttribute('aria-selected')) !== 'true') {
    await tabBtn.scrollIntoViewIfNeeded();
    await tabBtn.click();
    await expect(tabBtn).toHaveAttribute('aria-selected', 'true');
  }
  await settled(page);
}

async function closeSheetIfCompact(page: Page) {
  const closeBtn = page.getByRole('button', { name: 'Close sheet' });
  if (await closeBtn.isVisible()) {
    await closeBtn.click();
    await settled(page);
  }
}

const pose = (page: Page, bone: HumanBone) =>
  page.evaluate((b) => window.__ripple!.getDoc().objects['char-1']!.pose[b] ?? null, bone) as Promise<Quat | null>;

function angleBetween(a: Quat | null, b: Quat | null): number {
  const qa = a ?? [0, 0, 0, 1];
  const qb = b ?? [0, 0, 0, 1];
  const dot =
    Math.abs(qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3]) /
    (Math.hypot(...qa) * Math.hypot(...qb));
  return 2 * Math.acos(Math.min(1, dot));
}

async function longPress(page: Page, at: { x: number; y: number }) {
  await dispatchSteps(page, [{ type: 'pointerdown', id: 51, pointerType: 'touch', ...at, frames: 1 }]);
  await page.evaluate(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const t0 = performance.now();
    while (performance.now() - t0 < 650) await frame();
    await frame();
  });
  await dispatchSteps(page, [{ type: 'pointerup', id: 51, pointerType: 'touch', ...at, frames: 1 }]);
}

test('1-tap IK/FK toggle switches modes and shows/hides IK handles', async ({ page }) => {
  const errors = await boot(page);
  expect(await page.evaluate(() => window.__ripple!.getPoseMode())).toBe('ik');
  await expect(page.getByTestId('pose-mode-ik')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('pose-mode-fk')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('ik-handle-leftHand')).toBeVisible();

  await page.getByTestId('pose-mode-fk').click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getPoseMode())).toBe('fk');
  await expect(page.getByTestId('pose-mode-fk')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('ik-handle-leftHand')).toHaveCount(0);

  await page.getByTestId('pose-mode-ik').click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getPoseMode())).toBe('ik');
  await expect(page.getByTestId('pose-mode-ik')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('ik-handle-leftHand')).toBeVisible();
  expect(errors).toEqual([]);
});

test('IK hand drag moves arm and two-finger tap undoes in one step', async ({ page }) => {
  const errors = await boot(page);
  const beforeUpper = await pose(page, 'leftUpperArm');
  const beforeLower = await pose(page, 'leftLowerArm');
  const hand = (await page.evaluate(() => window.__ripple!.getIkHandlePoint('char-1', 'leftHand')))!;
  expect(hand).toBeTruthy();

  await touchDrag(page, hand, { x: hand.x + 60, y: hand.y - 70 }, 'pen');

  expect(await page.evaluate(() => window.__ripple!.getSelection())).toEqual({
    objectId: 'char-1',
    bone: 'leftHand',
  });
  expect(angleBetween(beforeUpper, await pose(page, 'leftUpperArm'))).toBeGreaterThan(0.05);
  expect(angleBetween(beforeLower, await pose(page, 'leftLowerArm'))).toBeGreaterThan(0.05);

  await multiTap(page, 2);
  await expect.poll(async () => angleBetween(beforeUpper, await pose(page, 'leftUpperArm'))).toBeLessThan(1e-5);
  await expect.poll(async () => angleBetween(beforeLower, await pose(page, 'leftLowerArm'))).toBeLessThan(1e-5);
  expect(errors).toEqual([]);
});

test('cancelled IK drag restores pose and records nothing', async ({ page }) => {
  const errors = await boot(page);
  await page.evaluate(() => window.__ripple!.rotateBone('char-1', 'head', [0, 0.3826834, 0, 0.9238795]));
  const beforeUpper = await pose(page, 'leftUpperArm');
  const beforeLower = await pose(page, 'leftLowerArm');
  const hand = (await page.evaluate(() => window.__ripple!.getIkHandlePoint('char-1', 'leftHand')))!;

  const steps: Step[] = [{ type: 'pointerdown', id: 15, pointerType: 'pen', x: hand.x, y: hand.y, frames: 1 }];
  for (let i = 1; i <= 6; i++) {
    steps.push({
      type: 'pointermove',
      id: 15,
      pointerType: 'pen',
      x: hand.x + (55 * i) / 6,
      y: hand.y - (55 * i) / 6,
      frames: 1,
    });
  }
  await dispatchSteps(page, steps);
  expect(angleBetween(beforeUpper, await pose(page, 'leftUpperArm'))).toBeGreaterThan(0.05);

  await dispatchSteps(page, [
    { type: 'pointercancel', id: 15, pointerType: 'pen', x: hand.x + 55, y: hand.y - 55, frames: 1 },
  ]);
  expect(angleBetween(beforeUpper, await pose(page, 'leftUpperArm'))).toBeLessThan(1e-6);
  expect(angleBetween(beforeLower, await pose(page, 'leftLowerArm'))).toBeLessThan(1e-6);

  // Next undo removes the prior head rotation, proving the cancelled drag recorded nothing.
  await page.evaluate(() => window.__ripple!.undo());
  expect(await pose(page, 'head')).toBeNull();
  expect(errors).toEqual([]);
});

test('pinning feet and dragging hips crouches the character in one undo step', async ({ page }) => {
  const errors = await boot(page);
  await openTab(page, 'pose');

  const pinLeft = page.getByTestId('pin-btn-leftFoot');
  const pinRight = page.getByTestId('pin-btn-rightFoot');
  await pinLeft.scrollIntoViewIfNeeded();
  await pinLeft.click();
  await pinRight.scrollIntoViewIfNeeded();
  await pinRight.click();
  await expect(pinLeft).toHaveAttribute('aria-pressed', 'true');
  await expect(pinRight).toHaveAttribute('aria-pressed', 'true');

  const pins = await page.evaluate(() => window.__ripple!.getDoc().objects['char-1']!.pins);
  expect(pins.leftFoot?.pinned).toBe(true);
  expect(pins.rightFoot?.pinned).toBe(true);

  await closeSheetIfCompact(page);

  const beforeLeftUpper = await pose(page, 'leftUpperLeg');
  const beforeLeftLower = await pose(page, 'leftLowerLeg');
  const beforeRightUpper = await pose(page, 'rightUpperLeg');
  const beforeRightLower = await pose(page, 'rightLowerLeg');
  const hips = (await page.evaluate(() => window.__ripple!.getIkHandlePoint('char-1', 'hips')))!;
  expect(hips).toBeTruthy();

  await touchDrag(page, hips, { x: hips.x, y: hips.y + 45 }, 'touch');

  const rootY = await page.evaluate(() => window.__ripple!.getDoc().objects['char-1']!.poseRootOffset[1]);
  expect(rootY).toBeLessThan(-0.02);
  expect(angleBetween(beforeLeftUpper, await pose(page, 'leftUpperLeg'))).toBeGreaterThan(0.05);
  expect(angleBetween(beforeLeftLower, await pose(page, 'leftLowerLeg'))).toBeGreaterThan(0.05);
  expect(angleBetween(beforeRightUpper, await pose(page, 'rightUpperLeg'))).toBeGreaterThan(0.05);
  expect(angleBetween(beforeRightLower, await pose(page, 'rightLowerLeg'))).toBeGreaterThan(0.05);

  await page.evaluate(() => window.__ripple!.undo());
  await expect.poll(() => page.evaluate(() => window.__ripple!.getDoc().objects['char-1']!.poseRootOffset[1])).toBe(0);
  expect(errors).toEqual([]);
});

test('joint limits toggle updates doc and persists across reload', async ({ page }) => {
  const errors = await boot(page);
  await openTab(page, 'pose');

  const limitsSwitch = page.getByTestId('toggle-joint-limits');
  await expect(limitsSwitch).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => window.__ripple!.getDoc().posing.jointLimits)).toBe(true);

  await limitsSwitch.click();
  await expect(limitsSwitch).toHaveAttribute('aria-checked', 'false');
  expect(await page.evaluate(() => window.__ripple!.getDoc().posing.jointLimits)).toBe(false);

  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForFunction(
    () =>
      new Promise<boolean>((resolve) => {
        const req = indexedDB.open('keyval-store');
        req.onsuccess = () => {
          const g = req.result.transaction('keyval').objectStore('keyval').get('ripplepose:autosave:v1');
          g.onsuccess = () => resolve(g.result?.posing?.jointLimits === false);
          g.onerror = () => resolve(false);
        };
        req.onerror = () => resolve(false);
      }),
  );

  await page.reload();
  await page.waitForFunction(() => !!window.__ripple?.getIkHandlePoint('char-1', 'leftHand'));
  expect(await page.evaluate(() => window.__ripple!.getDoc().posing.jointLimits)).toBe(false);

  await openTab(page, 'pose');
  await expect(page.getByTestId('toggle-joint-limits')).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('toggle-joint-limits').click();
  await expect(page.getByTestId('toggle-joint-limits')).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => window.__ripple!.getDoc().posing.jointLimits)).toBe(true);
  expect(errors).toEqual([]);
});

test('mirror, copy/paste, and context-menu reset limb each work in one undo step', async ({ page }) => {
  const errors = await boot(page);
  const asymmetric: Quat = [0.2, 0.3, -0.4, 0.8426149773176359];
  const mirroredRight: Quat = [0.2, -0.3, 0.4, 0.8426149773176359];

  await page.evaluate((q) => window.__ripple!.rotateBone('char-1', 'leftUpperArm', q), asymmetric);
  await openTab(page, 'pose');

  // Mirror L<->R
  const mirrorBtn = page.getByTestId('action-mirror-pose');
  await mirrorBtn.scrollIntoViewIfNeeded();
  await mirrorBtn.click();
  expect(angleBetween(await pose(page, 'rightUpperArm'), mirroredRight)).toBeLessThan(1e-5);
  expect(angleBetween(await pose(page, 'leftUpperArm'), RELAXED_POSE.leftUpperArm!)).toBeLessThan(1e-5);

  await page.evaluate(() => window.__ripple!.undo());
  expect(angleBetween(await pose(page, 'leftUpperArm'), asymmetric)).toBeLessThan(1e-5);
  expect(angleBetween(await pose(page, 'rightUpperArm'), RELAXED_POSE.rightUpperArm!)).toBeLessThan(1e-5);

  // Copy / Reset / Paste
  const copyBtn = page.getByTestId('action-copy-pose');
  const pasteBtn = page.getByTestId('action-paste-pose');
  const resetPoseBtn = page.getByTestId('action-reset-pose');
  await expect(pasteBtn).toBeDisabled();
  await copyBtn.scrollIntoViewIfNeeded();
  await copyBtn.click();
  await expect(pasteBtn).toBeEnabled();

  await resetPoseBtn.scrollIntoViewIfNeeded();
  await resetPoseBtn.click();
  expect(angleBetween(await pose(page, 'leftUpperArm'), RELAXED_POSE.leftUpperArm!)).toBeLessThan(1e-5);

  await pasteBtn.scrollIntoViewIfNeeded();
  await pasteBtn.click();
  expect(angleBetween(await pose(page, 'leftUpperArm'), asymmetric)).toBeLessThan(1e-5);

  await page.evaluate(() => window.__ripple!.undo());
  expect(angleBetween(await pose(page, 'leftUpperArm'), RELAXED_POSE.leftUpperArm!)).toBeLessThan(1e-5);
  await page.evaluate(() => window.__ripple!.redo());
  expect(angleBetween(await pose(page, 'leftUpperArm'), asymmetric)).toBeLessThan(1e-5);

  // ContextMenu: Reset limb
  await closeSheetIfCompact(page);
  const armPt = (await page.evaluate(() => window.__ripple!.getJointScreenPoint('char-1', 'leftUpperArm')))!;
  await longPress(page, armPt);
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Reset limb' }).click();
  await expect(menu).toBeHidden();
  expect(angleBetween(await pose(page, 'leftUpperArm'), RELAXED_POSE.leftUpperArm!)).toBeLessThan(1e-5);

  await page.evaluate(() => window.__ripple!.undo());
  expect(angleBetween(await pose(page, 'leftUpperArm'), asymmetric)).toBeLessThan(1e-5);
  expect(errors).toEqual([]);
});

test('Hands tab applies presets to Both hands in one undo step and supports Left-only', async ({ page }) => {
  const errors = await boot(page);
  await openTab(page, 'hands');

  await expect(page.getByTestId('hand-side-both')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('hand-preset-hand-fist').click();

  expect(await pose(page, 'leftIndexProximal')).not.toBeNull();
  expect(await pose(page, 'leftThumbProximal')).not.toBeNull();
  expect(await pose(page, 'rightIndexProximal')).not.toBeNull();
  expect(await pose(page, 'rightThumbProximal')).not.toBeNull();

  await page.evaluate(() => window.__ripple!.undo());
  expect(await pose(page, 'leftIndexProximal')).toBeNull();
  expect(await pose(page, 'rightIndexProximal')).toBeNull();

  await page.getByTestId('hand-side-left').click();
  await expect(page.getByTestId('hand-side-left')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('hand-preset-hand-point').click();

  expect(await pose(page, 'leftIndexProximal')).not.toBeNull();
  expect(await pose(page, 'rightIndexProximal')).toBeNull();
  expect(errors).toEqual([]);
});
