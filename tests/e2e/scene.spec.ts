import { test, expect, type Page } from '@playwright/test';

test.describe.configure({ timeout: 90_000 });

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

const order = (page: Page) => page.evaluate(() => window.__ripple!.getDoc().order);
const painted = (page: Page) => page.evaluate(() => window.__ripple!.countPaintedPixels());

test('adds a second figure, which is really rendered', async ({ page }) => {
  const errors = await boot(page);

  // Clear the studio backdrop and floor grid so the pixel count measures figure
  // silhouettes only, not the Phase 3 curved cyclorama wall.
  await page.evaluate(() => {
    window.__ripple!.setEnvironment('none');
    window.__ripple!.setGridVisible(false);
  });

  const id = await page.evaluate(() => window.__ripple!.addCharacter());
  expect(id).toBe('char-2');
  await expect.poll(() => order(page)).toEqual(['char-1', 'char-2']);

  // The second figure has a placement of its own, beside the first, not stacked on it.
  const pos = await page.evaluate(() => window.__ripple!.getWorldPosition('char-2'));
  expect(pos).not.toBeNull();
  expect(pos![0]).toBeGreaterThan(0);

  // Framing the stage puts both on screen.
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-2', 'hips'));
  await expect.poll(() => page.evaluate(() => window.__ripple!.frameAll()), { timeout: 20_000 }).toBe(true);
  await settled(page);
  const withTwo = await painted(page);
  expect(withTwo).toBeGreaterThan(400);

  // Undo removes the added figure while keeping the exact same camera framing, so
  // the paint count can only drop if char-2 was genuinely drawn on screen.
  await page.evaluate(() => window.__ripple!.undo());
  await expect.poll(() => order(page)).toEqual(['char-1']);
  await expect.poll(() => painted(page), { timeout: 20_000 }).toBeLessThan(withTwo);
  expect(errors).toEqual([]);
});

test('the new figure is the one the panels act on', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => window.__ripple!.addCharacter());
  expect(await page.evaluate(() => window.__ripple!.getActiveObjectId())).toBe('char-2');

  await page.evaluate(() => window.__ripple!.rotateBone('char-2', 'head', [0, 0.3826834, 0, 0.9238795]));
  const head2 = await page.evaluate(() => window.__ripple!.getCharacter('char-2')!.pose.head?.[1] ?? 0);
  const head1 = await page.evaluate(() => window.__ripple!.getCharacter('char-1')!.pose.head?.[1] ?? 0);
  expect(head2).toBeCloseTo(0.3826834);
  expect(head1).toBe(0);
});

test('copies a pose from one figure to another', async ({ page }) => {
  const errors = await boot(page);
  await page.evaluate(() => window.__ripple!.addCharacter());
  await page.evaluate(() => window.__ripple!.rotateBone('char-1', 'head', [0, 0.3826834, 0, 0.9238795]));

  await page.evaluate(() => window.__ripple!.setActiveObject('char-1'));
  await openTab(page, 'pose');
  await page.getByTestId('action-copy-pose').click();
  await settled(page);

  // Switch to the other figure: paste must land there, not on the source.
  await page.evaluate(() => window.__ripple!.setActiveObject('char-2'));
  await settled(page);
  await page.getByTestId('action-paste-pose').click();

  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-2')!.pose.head?.[1] ?? 0))
    .toBeCloseTo(0.3826834);
  expect(errors).toEqual([]);
});

test('deleting one figure leaves the other drawn, and the last one is kept', async ({ page }) => {
  const errors = await boot(page);
  // Clear the backdrop and grid so the pixel count verifies the surviving figure's
  // silhouette, not the studio cyclorama wall.
  await page.evaluate(() => {
    window.__ripple!.setEnvironment('none');
    window.__ripple!.setGridVisible(false);
  });
  await page.evaluate(() => window.__ripple!.addCharacter());
  await expect.poll(() => order(page)).toEqual(['char-1', 'char-2']);

  await page.evaluate(() => window.__ripple!.setActiveObject('char-2'));
  expect(await page.evaluate(() => window.__ripple!.deleteSelected())).toBe(true);
  await expect.poll(() => order(page)).toEqual(['char-1']);

  // The survivor is still on screen: one figure's teardown must not blank another's geometry.
  await expect.poll(() => painted(page), { timeout: 20_000 }).toBeGreaterThan(200);

  // An empty stage has nothing to pose, so the last figure stays.
  expect(await page.evaluate(() => window.__ripple!.deleteSelected())).toBe(false);
  expect(await order(page)).toEqual(['char-1']);
  expect(errors).toEqual([]);
});

test('undo removes an added figure', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => window.__ripple!.addCharacter());
  await expect.poll(() => order(page)).toEqual(['char-1', 'char-2']);
  await page.evaluate(() => window.__ripple!.undo());
  await expect.poll(() => order(page)).toEqual(['char-1']);
});

test('the outliner lists figures in draw order', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => window.__ripple!.addCharacter());
  const rows = await page.evaluate(() => window.__ripple!.getOutlinerRows());
  expect(rows.map((r) => r.id)).toEqual(['char-1', 'char-2']);
  expect(rows.every((r) => r.kind === 'character' && r.depth === 0)).toBe(true);
  expect(rows.map((r) => r.name)).toEqual(['Character 1', 'Character 2']);
});
