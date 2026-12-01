import { test, expect, type Page } from '@playwright/test';
import { RELAXED_POSE } from '../../src/doc/defaults';
import type { PropObject, Quat } from '../../src/doc/types';
import { tap, touchDrag } from './helpers/pointers';

test.describe.configure({ timeout: 60_000 });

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

test('add prop, attach to hand, follows pose, and detach keeps world position', async ({ page }) => {
  const errors = await boot(page);
  await openSceneTab(page);

  const propsTab = page.getByTestId('add-tab-props');
  await propsTab.scrollIntoViewIfNeeded();
  await propsTab.click();
  await expect(propsTab).toHaveAttribute('aria-selected', 'true');

  const addSword = page.getByTestId('add-prop-sword');
  await addSword.scrollIntoViewIfNeeded();
  await addSword.click();

  const swordId = await page.evaluate(() => {
    const doc = window.__ripple!.getDoc();
    return doc.order.find((id) => {
      const o = doc.objects[id];
      return o?.kind === 'prop' && o.prop === 'sword';
    });
  });
  expect(swordId).toBeTruthy();
  await expect(page.getByTestId(`outliner-row-${swordId!}`)).toBeVisible();

  const quickAttach = page.getByTestId('prop-quick-attach-btn');
  await quickAttach.scrollIntoViewIfNeeded();
  await quickAttach.click();

  await expect
    .poll(() =>
      page.evaluate((id) => (window.__ripple!.getDoc().objects[id] as PropObject | undefined)?.attachment, swordId!),
    )
    .toMatchObject({ objectId: 'char-1', bone: 'rightHand' });

  await page.waitForFunction((id) => !!window.__ripple!.getObjectScreenPoint(id), swordId!);
  await waitFrames(page, 2);

  const beforeScreen = (await page.evaluate((id) => window.__ripple!.getObjectScreenPoint(id), swordId!))!;
  expect(beforeScreen).toBeTruthy();

  // Raise rightUpperArm significantly so the attached sword moves across the screen.
  const raisedArm: Quat = [0, 0, -Math.SQRT1_2, Math.SQRT1_2];
  await page.evaluate(
    ([q]) => window.__ripple!.rotateBone('char-1', 'rightUpperArm', q),
    [raisedArm] as const,
  );
  await waitFrames(page, 3);

  const afterScreen = (await page.evaluate((id) => window.__ripple!.getObjectScreenPoint(id), swordId!))!;
  expect(Math.hypot(afterScreen.x - beforeScreen.x, afterScreen.y - beforeScreen.y)).toBeGreaterThan(10);

  // Detach keeping live world position.
  const detachBtn = page.getByTestId('prop-detach-btn');
  await detachBtn.scrollIntoViewIfNeeded();
  await detachBtn.click();

  const detached = (await page.evaluate(
    (id) => window.__ripple!.getDoc().objects[id] as PropObject,
    swordId!,
  ))!;
  expect(detached.attachment).toBeUndefined();
  expect(Math.hypot(...detached.position)).toBeGreaterThan(0.3);
  await waitFrames(page, 2);
  const detachedScreen = (await page.evaluate((id) => window.__ripple!.getObjectScreenPoint(id), swordId!))!;

  // Rotating the arm back must leave the detached sword in place.
  await page.evaluate(
    (q) => window.__ripple!.rotateBone('char-1', 'rightUpperArm', q),
    RELAXED_POSE.rightUpperArm!,
  );
  await waitFrames(page, 3);

  const afterArmBack = (await page.evaluate(
    (id) => window.__ripple!.getDoc().objects[id] as PropObject,
    swordId!,
  ))!;
  expect(afterArmBack.position[0]).toBeCloseTo(detached.position[0], 4);
  expect(afterArmBack.position[1]).toBeCloseTo(detached.position[1], 4);
  expect(afterArmBack.position[2]).toBeCloseTo(detached.position[2], 4);

  const afterArmBackScreen = (await page.evaluate((id) => window.__ripple!.getObjectScreenPoint(id), swordId!))!;
  expect(Math.hypot(afterArmBackScreen.x - detachedScreen.x, afterArmBackScreen.y - detachedScreen.y)).toBeLessThan(2);

  // Undo arm rotation back, then undo detach -> attached again; redo -> detached at same spot.
  await page.evaluate(() => window.__ripple!.undo());
  await page.evaluate(() => window.__ripple!.undo());
  const reattached = (await page.evaluate(
    (id) => window.__ripple!.getDoc().objects[id] as PropObject,
    swordId!,
  ))!;
  expect(reattached.attachment).toMatchObject({ objectId: 'char-1', bone: 'rightHand' });

  await page.evaluate(() => window.__ripple!.redo());
  const redetached = (await page.evaluate(
    (id) => window.__ripple!.getDoc().objects[id] as PropObject,
    swordId!,
  ))!;
  expect(redetached.attachment).toBeUndefined();
  expect(redetached.position[0]).toBeCloseTo(detached.position[0], 4);
  expect(redetached.position[1]).toBeCloseTo(detached.position[1], 4);
  expect(redetached.position[2]).toBeCloseTo(detached.position[2], 4);
  expect(errors).toEqual([]);
});

test('ground-plane drag moves unattached prop in 1 undo step, and locked/hidden objects refuse interaction', async ({
  page,
}) => {
  const errors = await boot(page);
  const cubeId = (await page.evaluate(() => window.__ripple!.addProp('cube', [0.6, 0, 0])))!;
  expect(cubeId).toBeTruthy();

  await page.waitForFunction((id) => !!window.__ripple!.getObjectScreenPoint(id), cubeId);
  await waitFrames(page, 2);
  await closeSheetIfCompact(page);

  const startPos = await page.evaluate(
    (id) => (window.__ripple!.getDoc().objects[id] as PropObject).position,
    cubeId,
  );
  const cubeScreen = (await page.evaluate((id) => window.__ripple!.getObjectScreenPoint(id), cubeId))!;
  await touchDrag(page, cubeScreen, { x: cubeScreen.x + 85, y: cubeScreen.y + 20 }, 'touch');
  await waitFrames(page, 2);

  const draggedPos = await page.evaluate(
    (id) => (window.__ripple!.getDoc().objects[id] as PropObject).position,
    cubeId,
  );
  expect(Math.hypot(draggedPos[0] - startPos[0], draggedPos[2] - startPos[2])).toBeGreaterThan(0.05);

  // Single undo restores original floor position.
  await page.evaluate(() => window.__ripple!.undo());
  await expect
    .poll(() =>
      page.evaluate((id) => (window.__ripple!.getDoc().objects[id] as PropObject).position, cubeId),
    )
    .toEqual(startPos);

  // Lock in Outliner -> drag and transform refuse mutation.
  await openSceneTab(page);
  const lockBtn = page.getByTestId(`outliner-lock-${cubeId}`);
  await lockBtn.scrollIntoViewIfNeeded();
  await lockBtn.click();
  await expect(lockBtn).toHaveAttribute('aria-pressed', 'true');

  await closeSheetIfCompact(page);
  await waitFrames(page, 2);
  const lockedScreen = (await page.evaluate((id) => window.__ripple!.getObjectScreenPoint(id), cubeId))!;
  await touchDrag(page, lockedScreen, { x: lockedScreen.x + 80, y: lockedScreen.y + 20 }, 'touch');
  const transformApplied = await page.evaluate(
    (id) => window.__ripple!.setObjectTransform(id, { position: [2, 0, 2] }),
    cubeId,
  );
  expect(transformApplied).toBe(false);
  expect(
    await page.evaluate((id) => (window.__ripple!.getDoc().objects[id] as PropObject).position, cubeId),
  ).toEqual(startPos);

  // Hide in Outliner -> visible becomes false and picking ignores it cleanly.
  await openSceneTab(page);
  const eyeBtn = page.getByTestId(`outliner-eye-${cubeId}`);
  await eyeBtn.scrollIntoViewIfNeeded();
  await eyeBtn.click();
  const hiddenCube = await page.evaluate(
    (id) => window.__ripple!.getDoc().objects[id] as PropObject,
    cubeId,
  );
  expect(hiddenCube.visible).toBe(false);

  await closeSheetIfCompact(page);
  await page.evaluate(() => window.__ripple!.setActiveObject('char-1'));
  await waitFrames(page, 2);
  const hiddenScreen = await page.evaluate((id) => window.__ripple!.getObjectScreenPoint(id), cubeId);
  expect(hiddenScreen).toBeTruthy();
  await tap(page, hiddenScreen!, 'touch');
  await touchDrag(page, hiddenScreen!, { x: hiddenScreen!.x + 70, y: hiddenScreen!.y + 15 }, 'touch');

  expect(await page.evaluate(() => window.__ripple!.getActiveObjectId())).toBe('char-1');
  expect(
    await page.evaluate((id) => (window.__ripple!.getDoc().objects[id] as PropObject).position, cubeId),
  ).toEqual(startPos);
  expect(errors).toEqual([]);
});
