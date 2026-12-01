import { test, expect, type Page } from '@playwright/test';
import type { BodyParams } from '../../src/doc/types';
import { dispatchSteps } from './helpers/pointers';

// Software WebGL in CI containers makes the high-DPR iPad project slow; give these UI flows room.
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

const body = (page: Page) =>
  page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body) as Promise<BodyParams>;

const LANDSCAPE = { width: 1180, height: 820 };
const PORTRAIT = { width: 820, height: 1180 };

/** Shows the body sliders: opens the panel (landscape) or the bottom sheet (portrait / phone) and switches to the Body tab. */
async function openBody(page: Page) {
  const slider = page.getByRole('slider', { name: 'Weight' });
  if (await slider.isVisible()) return;
  const bodyTab = page.getByTestId('tab-body');
  if (!(await bodyTab.isVisible())) {
    await page.getByRole('button', { name: 'Body', exact: true }).click();
    await expect(bodyTab).toBeVisible();
  }
  await bodyTab.click();
  await expect(slider).toBeVisible();
  await settled(page);
}

/** Waits until no CSS transition or animation is running (the sheet / panel has arrived). */
async function settled(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
}

test('Ctrl+Z / Ctrl+Shift+Z undo and redo a slider change', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop keyboard');
  const errors = await boot(page);
  await openBody(page);
  const weight = page.getByRole('slider', { name: 'Weight' });
  await weight.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const changed = (await body(page)).weight;
  expect(changed).toBeGreaterThan(0);
  // Each key press is its own step: one undo leaves the first one.
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await body(page)).weight).toBeGreaterThan(0);
  await expect.poll(async () => (await body(page)).weight).toBeLessThan(changed);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await body(page)).weight).toBe(0);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await body(page)).weight).toBeCloseTo(changed);
  expect(errors).toEqual([]);
});

test('keyboard: Esc deselects', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop keyboard');
  const errors = await boot(page);
  await page.evaluate(() => window.__ripple!.select({ objectId: 'char-1', bone: 'head' }));
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getSelection())).toBeNull();
  // R and V no longer pick tools in Phase 1: they do nothing.
  await page.keyboard.press('r');
  await page.keyboard.press('v');
  await expect(page.getByRole('button', { name: /Select tool|Rotate tool/ })).toHaveCount(0);
  expect(await page.evaluate(() => window.__ripple!.getSelection())).toBeNull();
  expect(errors).toEqual([]);
});

async function longPress(page: Page, at: { x: number; y: number }) {
  await dispatchSteps(page, [{ type: 'pointerdown', id: 51, pointerType: 'touch', ...at, frames: 1 }]);
  // Hold for 650ms of page time *and* until frames have run past it: the long-press is detected
  // on animation frames, which a loaded CI machine can deliver far apart.
  await page.evaluate(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const t0 = performance.now();
    while (performance.now() - t0 < 650) await frame();
    await frame();
  });
  await dispatchSteps(page, [{ type: 'pointerup', id: 51, pointerType: 'touch', ...at, frames: 1 }]);
}

test('long-press on a joint opens menu and Reset joint returns it to its starting angle in one undo step', async ({ page }) => {
  const errors = await boot(page);
  const arm = () => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.pose.leftUpperArm ?? null);
  const start = await arm();
  expect(start).not.toBeNull();
  const p = (await page.evaluate(() => window.__ripple!.jointScreenPoint('char-1', 'leftUpperArm')))!;
  const menu = page.getByRole('menu');
  const reset = menu.getByRole('menuitem', { name: 'Reset joint' });

  // At its starting angle already: the item is disabled. Esc closes the menu.
  await longPress(page, p);
  await expect(menu).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getSelection())).toEqual({
    objectId: 'char-1',
    bone: 'leftUpperArm',
  });
  await expect(reset).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  // Bend the arm, then reset it.
  const bent: [number, number, number, number] = [0, 0, 0.5, 0.866];
  await page.evaluate((q) => window.__ripple!.rotateBone('char-1', 'leftUpperArm', q), bent);
  expect(await arm()).toEqual(bent);
  await longPress(page, p);
  await expect(menu).toBeVisible();
  await expect(reset).toBeEnabled();
  await expect(reset).toBeFocused();
  const box = (await reset.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  await reset.click();
  await expect(menu).toBeHidden();
  // Back at the starting pose (the arm hangs where it began), not the stiff A-pose.
  expect(await arm()).toEqual(start);

  // One undo step brings the bend back.
  await page.evaluate(() => window.__ripple!.undo());
  expect(await arm()).toEqual(bent);
  expect(errors).toEqual([]);
});

test('select a joint, long-press it: the Reset joint menu opens (touch)', async ({ page }) => {
  const errors = await boot(page);
  // Move the arm off its starting angle so Reset joint has something to do.
  await page.evaluate(() => window.__ripple!.rotateBone('char-1', 'leftUpperArm', [0, 0, 0.5, 0.866]));
  await page.evaluate(() => window.__ripple!.select({ objectId: 'char-1', bone: 'leftUpperArm' }));
  await page.waitForFunction(() => !!window.__ripple!.getGizmoScreen());
  // The gizmo's edge-on rings cross the joint centre; the centre still belongs to the joint.
  const p = (await page.evaluate(() => window.__ripple!.jointScreenPoint('char-1', 'leftUpperArm')))!;
  await longPress(page, p);
  const menu = page.getByRole('menu', { name: 'Left upper arm joint' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Reset joint' })).toBeEnabled();
  expect(await page.evaluate(() => window.__ripple!.getSelection())).toEqual({ objectId: 'char-1', bone: 'leftUpperArm' });
  expect(errors).toEqual([]);
});

test('long-press on empty space opens no menu', async ({ page }) => {
  const errors = await boot(page);
  await longPress(page, { x: 20, y: 20 });
  await page.waitForTimeout(100);
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('all interactive controls are ≥44×44', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch layouts only');
  const errors = await boot(page);
  const check = async () => {
    await settled(page);
    // Every visible control, measured in one pass.
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button, [role=slider], input[type=range], input[type=search], [role=menuitem], [role=radio], [role=tab], [role=switch]')]
        .filter((el) => el.checkVisibility({ visibilityProperty: true }))
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { name: el.getAttribute('aria-label') ?? el.textContent, w: r.width, h: r.height };
        }),
    );
    expect(small.length).toBeGreaterThan(3);
    expect(small.filter((c) => c.w < 44 || c.h < 44)).toEqual([]);
  };
  await check();
  if (!(await page.getByTestId('tab-pose').isVisible())) {
    await page.getByRole('button', { name: 'Body', exact: true }).click();
    await expect(page.getByTestId('tab-pose')).toBeVisible();
  }
  for (const tab of ['scene', 'pose', 'hands', 'library', 'body', 'studio'] as const) {
    const tabBtn = page.getByTestId(`tab-${tab}`);
    await tabBtn.scrollIntoViewIfNeeded();
    await tabBtn.click();
    await expect(tabBtn).toHaveAttribute('aria-selected', 'true');
    await check();
    if (tab === 'scene') {
      for (const addTab of ['props', 'animals', 'figures'] as const) {
        const subBtn = page.getByTestId(`add-tab-${addTab}`);
        await subBtn.scrollIntoViewIfNeeded();
        await subBtn.click();
        await expect(subBtn).toHaveAttribute('aria-selected', 'true');
        await check();
      }
    }
    if (tab === 'studio') {
      for (const sub of ['camera', 'look'] as const) {
        const subBtn = page.getByTestId(`studio-subtab-${sub}`);
        await subBtn.scrollIntoViewIfNeeded();
        await subBtn.click();
        await expect(subBtn).toHaveAttribute('aria-selected', 'true');
        await check();
      }
    }
  }
  expect(errors).toEqual([]);
});

test('landscape iPad shows tool rail; portrait shows bottom toolbar', async ({ page }) => {
  await page.setViewportSize(LANDSCAPE);
  const errors = await boot(page);
  const rail = page.getByTestId('tool-rail');
  const bar = page.getByTestId('bottom-toolbar');
  const panel = page.getByTestId('body-panel');
  await expect(rail).toBeVisible();
  await expect(panel).toBeVisible();
  await expect(bar).toHaveCount(0);
  // The canvas fills the space between rail and panel.
  const r = (await rail.boundingBox())!;
  const pb = (await panel.boundingBox())!;
  expect(pb.width).toBeCloseTo(320, 0);
  await expect
    .poll(async () => {
      const c = (await page.locator('[data-testid="viewport"] canvas').boundingBox())!;
      return [Math.round(c.x), Math.round(c.x + c.width)];
    })
    .toEqual([Math.round(r.x + r.width), Math.round(pb.x)]);
  for (const name of ['Undo', 'Redo', 'Frame character', 'Focus mode']) {
    await expect(rail.getByRole('button', { name, exact: true })).toBeVisible();
  }

  await page.setViewportSize(PORTRAIT);
  await expect(bar).toBeVisible();
  await expect(rail).toHaveCount(0);
  for (const name of ['Undo', 'Redo', 'Frame character', 'Focus mode', 'Body']) {
    await expect(bar.getByRole('button', { name, exact: true })).toBeVisible();
  }
  // Undo is unavailable until something changes.
  await expect(bar.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  expect(errors).toEqual([]);
});

test('slider drag is one undo step', async ({ page }) => {
  const errors = await boot(page);
  await openBody(page);
  const slider = page.getByRole('slider', { name: 'Weight' });
  await slider.scrollIntoViewIfNeeded();
  const b = (await slider.boundingBox())!;
  const y = b.y + b.height / 2;
  const x0 = b.x + b.width / 2; // weight 0 sits mid-track, under the thumb
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x0 + i * 10, y);
  await page.mouse.up();
  const dragged = (await body(page)).weight;
  expect(dragged).toBeGreaterThan(0.1);
  // The live value is shown beside the label.
  await expect(page.getByTestId('value-weight')).toHaveText(`+${Math.round(dragged * 100)}`);

  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await undo.click();
  await expect.poll(async () => (await body(page)).weight).toBe(0);
  await expect(undo).toBeDisabled();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect.poll(async () => (await body(page)).weight).toBeCloseTo(dragged);
  expect(errors).toEqual([]);
});

test('double-tap a slider label resets it in one undo step', async ({ page }) => {
  const errors = await boot(page);
  await openBody(page);
  await page.getByRole('slider', { name: 'Height' }).fill('0.5');
  await expect.poll(async () => (await body(page)).height).toBeCloseTo(0.5);
  await page.getByText('Height', { exact: true }).dblclick();
  await expect.poll(async () => (await body(page)).height).toBe(0);
  await page.evaluate(() => window.__ripple!.undo());
  await expect.poll(async () => (await body(page)).height).toBeCloseTo(0.5);
  expect(errors).toEqual([]);
});

test('style segmented control switches style', async ({ page }) => {
  const errors = await boot(page);
  await openBody(page);
  const anime = page.getByRole('radio', { name: 'Anime' });
  await anime.click();
  await expect(anime).toHaveAttribute('aria-checked', 'true');
  expect((await body(page)).style).toBe('anime');
  expect(errors).toEqual([]);
});

test('focus mode hides panels and exit restores them', async ({ page }) => {
  const errors = await boot(page);
  await openBody(page);
  await page.getByRole('button', { name: 'Focus mode', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Weight' })).toBeHidden();
  await expect(page.getByTestId('tool-rail')).toHaveCount(0);
  await expect(page.getByTestId('bottom-toolbar')).toHaveCount(0);
  const exit = page.getByRole('button', { name: 'Exit focus mode' });
  await expect(exit).toBeVisible();
  // Only one control remains.
  await expect(page.locator('button:visible')).toHaveCount(1);
  await exit.click();
  await expect(page.getByRole('slider', { name: 'Weight' })).toBeVisible();
  await expect(exit).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('rotation to portrait keeps selection and camera', async ({ page }) => {
  await page.setViewportSize(LANDSCAPE);
  const errors = await boot(page);
  await page.evaluate(() => window.__ripple!.select({ objectId: 'char-1', bone: 'head' }));
  const cam = await page.evaluate(() => window.__ripple!.getCameraState());
  await page.setViewportSize(PORTRAIT);
  await expect(page.getByTestId('bottom-toolbar')).toBeVisible();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__ripple!.getSelection())).toEqual({ objectId: 'char-1', bone: 'head' });
  expect(await page.evaluate(() => window.__ripple!.getCameraState())).toEqual(cam);
  await page.setViewportSize(LANDSCAPE);
  await expect(page.getByTestId('tool-rail')).toBeVisible();
  expect(await page.evaluate(() => window.__ripple!.getSelection())).toEqual({ objectId: 'char-1', bone: 'head' });
  expect(errors).toEqual([]);
});

test('Frame button frames the character and saves the view', async ({ page }) => {
  const errors = await boot(page);
  const before = await page.evaluate(() => window.__ripple!.getCameraState());
  await page.evaluate(() => window.__ripple!.select({ objectId: 'char-1', bone: 'head' }));
  await page.getByRole('button', { name: 'Frame character', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCameraState())).not.toEqual(before);
  expect(errors).toEqual([]);
});

test('bottom sheet: drag up to 85%, swipe down steps back to 35% then closes', async ({ page }) => {
  // React renders the snap on its own schedule; a busy software-WebGL page can take seconds.
  const SLOW = { timeout: 15_000 };
  await page.setViewportSize(PORTRAIT);
  const errors = await boot(page);
  await page.getByRole('button', { name: 'Body', exact: true }).click();
  const sheet = page.getByTestId('bottom-sheet');
  await expect(sheet).toHaveAttribute('data-snap', 'peek', SLOW);
  // Sheet height as a share of the space above the toolbar, measured in one round trip.
  const share = () =>
    page.evaluate(() => {
      const s = document.querySelector('[data-testid="bottom-sheet"]')!.getBoundingClientRect();
      return s.height / document.querySelector('[data-testid="bottom-toolbar"]')!.getBoundingClientRect().top;
    });
  await expect.poll(share, SLOW).toBeCloseTo(0.35, 2);

  // Synthetic pointer events in one round trip: real input waits on frames, which a loaded
  // machine with software WebGL delivers seconds apart.
  const swipe = (dy: number) =>
    page.evaluate(async (dy) => {
      const title = document.querySelector('.sheet-title')!;
      const r = title.getBoundingClientRect();
      const x = r.left + 20;
      const y = r.top + r.height / 2;
      const ev = (type: string, cy: number) =>
        new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 71, pointerType: 'touch', isPrimary: true, clientX: x, clientY: cy, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
      title.dispatchEvent(ev('pointerdown', y));
      for (let i = 1; i <= 6; i++) {
        await new Promise((res) => setTimeout(res, 16));
        title.dispatchEvent(ev('pointermove', y + (dy * i) / 6));
      }
      title.dispatchEvent(ev('pointerup', y + dy));
    }, dy);
  await swipe(-450);
  await expect(sheet).toHaveAttribute('data-snap', 'full', SLOW);
  await expect.poll(share, SLOW).toBeCloseTo(0.85, 2);
  // Swipes down step back: full → 35% → closed.
  await swipe(400);
  await expect(sheet).toHaveAttribute('data-snap', 'peek', SLOW);
  await expect.poll(share, SLOW).toBeCloseTo(0.35, 2); // settled, not mid-transition
  await swipe(300);
  await expect(sheet).toHaveAttribute('data-snap', 'closed', SLOW);
  await expect(page.getByRole('slider', { name: 'Weight' })).toBeHidden();
  expect(errors).toEqual([]);
});

test('right-click on a joint opens the menu; an outside tap closes it and returns focus', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse');
  const errors = await boot(page);
  const frameBtn = page.getByRole('button', { name: 'Frame character', exact: true });
  await frameBtn.focus();
  const p = (await page.evaluate(() => window.__ripple!.jointScreenPoint('char-1', 'head')))!;
  await dispatchSteps(page, [
    { type: 'pointerdown', id: 61, pointerType: 'mouse', ...p, buttons: 2 },
    { type: 'pointerup', id: 61, pointerType: 'mouse', ...p, frames: 1 },
  ]);
  const menu = page.getByRole('menu', { name: 'Head joint' });
  await expect(menu).toBeVisible();
  // Clamped inside the viewport.
  const m = (await menu.boundingBox())!;
  const v = (await page.getByTestId('viewport').boundingBox())!;
  expect(m.x).toBeGreaterThanOrEqual(v.x);
  expect(m.y).toBeGreaterThanOrEqual(v.y);
  expect(m.x + m.width).toBeLessThanOrEqual(v.x + v.width);
  await page.mouse.click(v.x + 30, v.y + v.height - 30);
  await expect(menu).toBeHidden();
  await expect(frameBtn).toBeFocused();
  // The outside tap only closed the menu: the selection stays.
  expect(await page.evaluate(() => window.__ripple!.getSelection())).toEqual({ objectId: 'char-1', bone: 'head' });
  expect(errors).toEqual([]);
});

test('the 3D view has a descriptive label', async ({ page }) => {
  const errors = await boot(page);
  await expect(page.getByTestId('viewport')).toHaveAttribute(
    'aria-label',
    '3D view — drag to orbit, pinch to zoom, tap a joint to select it',
  );
  expect(errors).toEqual([]);
});

test('the joint menu closes when the layout changes', async ({ page }) => {
  await page.setViewportSize(LANDSCAPE);
  const errors = await boot(page);
  const p = (await page.evaluate(() => window.__ripple!.jointScreenPoint('char-1', 'leftUpperArm')))!;
  await longPress(page, p);
  await expect(page.getByRole('menu')).toBeVisible();
  await page.setViewportSize(PORTRAIT);
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** Opens the Scene inspector tab, in the landscape panel or the portrait/phone sheet. */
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

/**
 * The Props picker must sit fully inside its scroll container: no sideways scroll,
 * and the first two tiles on one row, both inside the visible panel/sheet width.
 */
async function expectPropsFitContainer(page: Page) {
  // Wide layout scrolls in the 320px panel; compact layout scrolls in the bottom sheet.
  const containerSel = await page.evaluate(() =>
    document.querySelector('[data-testid="app-shell"]')!.getAttribute('data-layout') === 'wide'
      ? '.panel-scroll'
      : '.sheet-scroll',
  );
  const scroll = page.locator(containerSel);
  await expect(scroll).toBeVisible();
  const widths = await scroll.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  expect(widths.scroll, `${containerSel} must not scroll sideways`).toBeLessThanOrEqual(widths.client + 1);

  const grid = page.locator('.prop-picker-grid');
  await expect(grid).toBeVisible();
  const tiles = grid.locator('.prop-btn');
  expect(await tiles.count()).toBeGreaterThanOrEqual(2);
  await tiles.nth(0).scrollIntoViewIfNeeded();
  await settled(page);

  const b0 = (await tiles.nth(0).boundingBox())!;
  const b1 = (await tiles.nth(1).boundingBox())!;
  const box = (await grid.boundingBox())!;
  const outer = (await scroll.boundingBox())!;

  // Two columns, left then right, on the same row.
  expect(b0.x).toBeLessThan(b1.x);
  expect(Math.abs(b0.y - b1.y)).toBeLessThan(4);
  // Both tiles are fully inside the picker grid...
  expect(b0.x).toBeGreaterThanOrEqual(box.x - 1);
  expect(b1.x + b1.width).toBeLessThanOrEqual(box.x + box.width + 1);
  // ...and fully inside the visible panel / sheet.
  expect(b0.x).toBeGreaterThanOrEqual(outer.x - 1);
  expect(b1.x + b1.width).toBeLessThanOrEqual(outer.x + outer.width + 1);
}

test('Scene Props tab shows 2 columns with no horizontal panel overflow', async ({ page }) => {
  await page.setViewportSize(LANDSCAPE);
  const errors = await boot(page);

  // Wide: the 320px right panel.
  await openSceneTab(page);
  const propsTab = page.getByTestId('add-tab-props');
  await propsTab.scrollIntoViewIfNeeded();
  await propsTab.click();
  await expect(propsTab).toHaveAttribute('aria-selected', 'true');
  await settled(page);
  await expectPropsFitContainer(page);

  // Compact: the same tab inside the portrait / phone bottom sheet.
  await page.setViewportSize(PORTRAIT);
  await expect(page.getByTestId('bottom-toolbar')).toBeVisible();
  await openSceneTab(page);
  await propsTab.scrollIntoViewIfNeeded();
  await propsTab.click();
  await expect(propsTab).toHaveAttribute('aria-selected', 'true');
  await settled(page);
  await expectPropsFitContainer(page);

  expect(errors).toEqual([]);
});

test('a slider drag ends only with its own pointer', async ({ page }) => {
  const errors = await boot(page);
  await openBody(page);
  const slider = page.getByRole('slider', { name: 'Weight' });
  await slider.dispatchEvent('pointerdown', { pointerId: 7, pointerType: 'touch', isPrimary: true });
  await page.evaluate(() =>
    window.__ripple!.rotateBone('char-1', 'head', [0, 0.2588, 0, 0.9659]),
  );
  // Another pointer (a palm) lifting must not end the drag: undo stays unavailable.
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 8 })));
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 9 })));
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7 })));
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('Studio Light, Camera & Look tabs have zero horizontal overflow and 6 tabs fit cleanly with >=44px targets', async ({
  page,
}) => {
  const expectNoHorizontalOverflow = async () => {
    const containerSel = await page.evaluate(() =>
      document.querySelector('[data-testid="app-shell"]')!.getAttribute('data-layout') === 'wide'
        ? '.panel-scroll'
        : '.sheet-scroll',
    );
    const scroll = page.locator(containerSel);
    await expect(scroll).toBeVisible();
    const widths = await scroll.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(widths.scroll, `${containerSel} must not scroll sideways`).toBeLessThanOrEqual(widths.client + 1);
  };

  const expectSixTabsFit = async () => {
    const tabList = page.locator('.inspector-tabs');
    await expect(tabList).toBeVisible();
    const metrics = await tabList.evaluate((el) => {
      const listRect = el.getBoundingClientRect();
      const tabs = [...el.querySelectorAll<HTMLElement>('[role="tab"]')].map((t) => {
        const r = t.getBoundingClientRect();
        return {
          id: t.getAttribute('data-testid'),
          w: r.width,
          h: r.height,
          left: r.left,
          right: r.right,
        };
      });
      return {
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        listLeft: listRect.left,
        listRight: listRect.right,
        tabs,
      };
    });
    expect(metrics.tabs.length).toBe(6);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
    for (const t of metrics.tabs) {
      expect(t.w, `${t.id} width >= 44`).toBeGreaterThanOrEqual(44);
      expect(t.h, `${t.id} height >= 44`).toBeGreaterThanOrEqual(44);
      expect(t.left, `${t.id} inside tablist left`).toBeGreaterThanOrEqual(metrics.listLeft - 1);
      expect(t.right, `${t.id} inside tablist right`).toBeLessThanOrEqual(metrics.listRight + 1);
    }
  };

  const checkStudioInCurrentLayout = async () => {
    const studioTab = page.getByTestId('tab-studio');
    if (!(await studioTab.isVisible())) {
      await page.getByRole('button', { name: 'Body', exact: true }).click();
      await expect(studioTab).toBeVisible();
    }
    await settled(page);
    await expectSixTabsFit();

    const quickSaveBtn = page.getByTestId('quick-save-png');
    await expect(quickSaveBtn).toBeVisible();
    const qsBox = (await quickSaveBtn.boundingBox())!;
    expect(qsBox.width).toBeGreaterThanOrEqual(44);
    expect(qsBox.height).toBeGreaterThanOrEqual(44);

    await studioTab.click();
    await expect(studioTab).toHaveAttribute('aria-selected', 'true');

    for (const sub of ['light', 'camera', 'look'] as const) {
      const subBtn = page.getByTestId(`studio-subtab-${sub}`);
      const subBox = (await subBtn.boundingBox())!;
      expect(subBox.width, `studio-subtab-${sub} width >= 44`).toBeGreaterThanOrEqual(44);
      expect(subBox.height, `studio-subtab-${sub} height >= 44`).toBeGreaterThanOrEqual(44);
    }

    const lightSubtab = page.getByTestId('studio-subtab-light');
    await lightSubtab.click();
    await expect(lightSubtab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('light-panel')).toBeVisible();
    await settled(page);
    await expectNoHorizontalOverflow();

    const camSubtab = page.getByTestId('studio-subtab-camera');
    await camSubtab.click();
    await expect(camSubtab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('camera-panel')).toBeVisible();
    await settled(page);
    await expectNoHorizontalOverflow();

    const lookSubtab = page.getByTestId('studio-subtab-look');
    await lookSubtab.click();
    await expect(lookSubtab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('look-panel')).toBeVisible();
    await settled(page);
    await expectNoHorizontalOverflow();
  };

  await page.setViewportSize(LANDSCAPE);
  const errors = await boot(page);
  await checkStudioInCurrentLayout();

  await page.setViewportSize(PORTRAIT);
  await expect(page.getByTestId('bottom-toolbar')).toBeVisible();
  await checkStudioInCurrentLayout();

  expect(errors).toEqual([]);
});
