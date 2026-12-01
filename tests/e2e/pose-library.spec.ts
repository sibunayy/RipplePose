import { test, expect, type Page } from '@playwright/test';
import { RELAXED_POSE } from '../../src/doc/defaults';
import type { Quat } from '../../src/doc/types';
import type { HumanBone } from '../../src/rig/humanBones';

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

async function openLibrary(page: Page) {
  const libTab = page.getByTestId('tab-library');
  if (!(await libTab.isVisible())) {
    await page.getByRole('button', { name: 'Body', exact: true }).click();
    await expect(libTab).toBeVisible();
  }
  if ((await libTab.getAttribute('aria-selected')) !== 'true') {
    await libTab.scrollIntoViewIfNeeded();
    await libTab.click();
    await expect(libTab).toHaveAttribute('aria-selected', 'true');
  }
  await expect(page.getByRole('searchbox', { name: 'Search poses' })).toBeVisible();
  await settled(page);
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

test('library lists 120+ poses, filters by search & category, and applies in one undo step', async ({ page }) => {
  const errors = await boot(page);
  await openLibrary(page);

  const cards = page.locator('[data-testid^="pose-card-"]');
  await expect.poll(() => cards.count()).toBeGreaterThanOrEqual(120);

  // Search filter
  const search = page.getByRole('searchbox', { name: 'Search poses' });
  await search.fill('Arabesque');
  await expect(page.getByTestId('pose-card-dance-ballet-arabesque')).toBeVisible();
  expect(await cards.count()).toBeLessThan(10);
  await search.fill('');
  await expect.poll(() => cards.count()).toBeGreaterThanOrEqual(120);

  // Category chips
  const chips = page.getByRole('group', { name: 'Pose categories' });
  const fightingChip = chips.getByRole('button', { name: 'Fighting', exact: true });
  await fightingChip.scrollIntoViewIfNeeded();
  await fightingChip.click();
  await expect(fightingChip).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('pose-card-fighting-boxing-guard')).toBeVisible();
  await expect(page.getByTestId('pose-card-dance-ballet-arabesque')).toHaveCount(0);

  const sittingChip = chips.getByRole('button', { name: 'Sitting', exact: true });
  await sittingChip.scrollIntoViewIfNeeded();
  await sittingChip.click();
  await expect(sittingChip).toHaveAttribute('aria-pressed', 'true');
  const chairCard = page.getByTestId('pose-card-sitting-chair-upright');
  await expect(chairCard).toBeVisible();

  // Apply pose in 1 undo step
  const beforeLeg = await pose(page, 'leftUpperLeg');
  await chairCard.getByRole('button', { name: 'Chair Upright', exact: true }).click();

  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getDoc().objects['char-1']!.poseRootOffset[1]))
    .toBeLessThan(-0.2);
  expect(angleBetween(beforeLeg, await pose(page, 'leftUpperLeg'))).toBeGreaterThan(0.5);

  await page.evaluate(() => window.__ripple!.undo());
  expect(await page.evaluate(() => window.__ripple!.getDoc().objects['char-1']!.poseRootOffset[1])).toBe(0);
  expect(angleBetween(beforeLeg, await pose(page, 'leftUpperLeg'))).toBeLessThan(1e-6);
  expect(errors).toEqual([]);
});

test('favourites persist across page reload', async ({ page }) => {
  const errors = await boot(page);
  await openLibrary(page);

  const favBtn = page.getByRole('button', { name: 'Favourite Chair Upright', exact: true });
  await favBtn.scrollIntoViewIfNeeded();
  await favBtn.click();
  await expect(favBtn).toHaveAttribute('aria-pressed', 'true');

  await page.waitForFunction(
    () =>
      new Promise<boolean>((resolve) => {
        const req = indexedDB.open('keyval-store');
        req.onsuccess = () => {
          const g = req.result.transaction('keyval').objectStore('keyval').get('ripplepose:fav-poses:v1');
          g.onsuccess = () => resolve(Array.isArray(g.result) && g.result.includes('sitting-chair-upright'));
          g.onerror = () => resolve(false);
        };
        req.onerror = () => resolve(false);
      }),
  );

  await page.reload();
  await page.waitForFunction(() => !!window.__ripple?.getIkHandlePoint('char-1', 'leftHand'));
  await openLibrary(page);

  const chips = page.getByRole('group', { name: 'Pose categories' });
  const favChip = chips.getByRole('button', { name: 'Favourites', exact: true });
  await favChip.scrollIntoViewIfNeeded();
  await favChip.click();
  await expect(favChip).toHaveAttribute('aria-pressed', 'true');

  const chairCard = page.getByTestId('pose-card-sitting-chair-upright');
  await expect(chairCard).toBeVisible();
  await expect(chairCard.getByRole('button', { name: 'Favourite Chair Upright', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(errors).toEqual([]);
});

test('save custom pose with thumbnail persists across reload and deletes cleanly', async ({ page }) => {
  const errors = await boot(page);
  const customArm: Quat = [0, 0, 0.5, 0.8660254];
  await page.evaluate((q) => window.__ripple!.rotateBone('char-1', 'leftUpperArm', q), customArm);

  await openLibrary(page);
  await page.getByTestId('save-pose-btn').click();
  const nameInput = page.getByRole('textbox', { name: 'Pose name' });
  await expect(nameInput).toBeVisible();
  await nameInput.fill('My Custom Stance');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  const chips = page.getByRole('group', { name: 'Pose categories' });
  const savedChip = chips.getByRole('button', { name: 'Saved', exact: true });
  await savedChip.scrollIntoViewIfNeeded();
  await savedChip.click();
  await expect(savedChip).toHaveAttribute('aria-pressed', 'true');

  const customCard = page.locator('.pose-card', { hasText: 'My Custom Stance' });
  await expect(customCard).toBeVisible();
  await customCard.scrollIntoViewIfNeeded();

  const img = customCard.locator('img');
  await expect(img).toHaveAttribute('src', /^data:image\//);
  await expect
    .poll(() =>
      img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0),
    )
    .toBe(true);

  await page.waitForFunction(
    () =>
      new Promise<boolean>((resolve) => {
        const req = indexedDB.open('keyval-store');
        req.onsuccess = () => {
          const g = req.result.transaction('keyval').objectStore('keyval').get('ripplepose:custom-poses:v1');
          g.onsuccess = () =>
            resolve(Array.isArray(g.result) && g.result.some((p: { name?: string }) => p.name === 'My Custom Stance'));
          g.onerror = () => resolve(false);
        };
        req.onerror = () => resolve(false);
      }),
  );

  await page.reload();
  await page.waitForFunction(() => !!window.__ripple?.getIkHandlePoint('char-1', 'leftHand'));
  await openLibrary(page);
  await chips.getByRole('button', { name: 'Saved', exact: true }).click();
  await expect(customCard).toBeVisible();
  await expect(customCard.locator('img')).toHaveAttribute('src', /^data:image\//);

  await customCard.getByRole('button', { name: 'Delete My Custom Stance', exact: true }).click();
  await expect(customCard).toHaveCount(0);
  await expect(page.getByText('No saved poses yet. Tap + to save the current pose.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('pose blend slider interpolates between poses and commits in one undo step', async ({ page }) => {
  const errors = await boot(page);
  await openLibrary(page);

  const initialLeg = await pose(page, 'leftUpperLeg');
  expect(angleBetween(initialLeg, RELAXED_POSE.leftUpperLeg ?? null)).toBeLessThan(1e-6);

  await page.getByTestId('blend-mode-btn').click();
  await expect(page.getByTestId('blend-mode-btn')).toHaveAttribute('aria-pressed', 'true');

  const chips = page.getByRole('group', { name: 'Pose categories' });
  const sittingChip = chips.getByRole('button', { name: 'Sitting', exact: true });
  await sittingChip.scrollIntoViewIfNeeded();
  await sittingChip.click();

  const chairCard = page.getByTestId('pose-card-sitting-chair-upright');
  await chairCard.scrollIntoViewIfNeeded();
  await chairCard.getByRole('button', { name: 'Blend toward Chair Upright', exact: true }).click();

  const blendBox = page.getByTestId('pose-blend-box');
  const slider = page.getByTestId('pose-blend-slider');
  await expect(blendBox).toBeVisible();
  await expect(slider).toBeVisible();

  await slider.scrollIntoViewIfNeeded();
  const b = (await slider.boundingBox())!;
  const y = b.y + b.height / 2;
  const xAt = (t: number) => b.x + 14 + (b.width - 28) * t;

  // Drag through multiple steps around ~50% (50% -> 25% -> 58%) in one pointer transaction.
  await page.mouse.move(xAt(0.5), y);
  await page.mouse.down();
  for (const t of [0.38, 0.25, 0.35, 0.45, 0.58]) {
    await page.mouse.move(xAt(t), y);
  }
  await page.mouse.up();

  const blendedRootY = await page.evaluate(() => window.__ripple!.getDoc().objects['char-1']!.poseRootOffset[1]);
  const blendedLeg = await pose(page, 'leftUpperLeg');
  // Strictly between relaxed standing (0) and full Chair Upright (-0.39)
  expect(blendedRootY).toBeLessThan(-0.1);
  expect(blendedRootY).toBeGreaterThan(-0.3);
  expect(angleBetween(initialLeg, blendedLeg)).toBeGreaterThan(0.2);

  await blendBox.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(blendBox).toBeHidden();
  expect(await page.evaluate(() => window.__ripple!.getDoc().objects['char-1']!.poseRootOffset[1])).toBeCloseTo(
    blendedRootY,
    5,
  );

  // One undo step reverts the entire blend cleanly back to the pre-blend pose.
  await page.evaluate(() => window.__ripple!.undo());
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getDoc().objects['char-1']!.poseRootOffset[1]))
    .toBe(0);
  expect(errors).toEqual([]);
});
