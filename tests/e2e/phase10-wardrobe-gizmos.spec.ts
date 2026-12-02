import { test, expect, type Page } from '@playwright/test';
import { CLOTHING_SWATCHES, HAIR_SWATCHES } from '../../src/doc/defaults';
import type { AnimalObject, CharacterObject, PropObject } from '../../src/doc/types';
import { touchDrag } from './helpers/pointers';
import { closeDrawerIfPortrait, expandSection, openTab, settled } from './helpers/ui';

test.describe.configure({ timeout: 90_000 });

interface GlbRecord {
  url: string;
  status: number;
}

async function boot(page: Page, size?: { width: number; height: number }) {
  const errors: string[] = [];
  const glbs: GlbRecord[] = [];
  const failedRequests: string[] = [];

  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('requestfailed', (req) => failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText ?? 'failed'})`));
  page.on('response', (res) => {
    if (res.url().toLowerCase().includes('.glb')) {
      glbs.push({ url: res.url(), status: res.status() });
    }
  });

  if (size) await page.setViewportSize(size);
  await page.goto('./?e2e');
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  return { errors, glbs, failedRequests };
}

async function waitFrames(page: Page, count = 3) {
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

test('QOL-9: default hair is enabled and hair presets & swatches load GLBs cleanly', async ({ page }) => {
  const { errors, glbs, failedRequests } = await boot(page);

  // Character 1 starts with hair enabled ('short-clean' or 'medium-clean'), never 'none'.
  const initialHair = await page.evaluate(() => {
    const doc = window.__ripple!.getDoc();
    const first = doc.objects[doc.order[0]!] as CharacterObject | undefined;
    return first?.hair;
  });
  expect(initialHair).toBeTruthy();
  expect(['short-clean', 'medium-clean']).toContain(initialHair!.style);
  expect(initialHair!.style).not.toBe('none');

  await openTab(page, 'body');
  await expandSection(page, 'section-hair');

  // Switch to Long Ponytail, Long Messy, hair swatch #1, and Bald (none).
  const ponytail = page.getByTestId('hair-style-ponytail-long');
  await ponytail.scrollIntoViewIfNeeded();
  await ponytail.click();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.hair?.style))
    .toBe('ponytail-long');
  await expect.poll(() => glbs.some((g) => g.url.includes('/hair/ponytail-long.glb') && g.status === 200)).toBe(true);

  const longMessy = page.getByTestId('hair-style-long-messy');
  await longMessy.scrollIntoViewIfNeeded();
  await longMessy.click();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.hair?.style))
    .toBe('long-messy');
  await expect.poll(() => glbs.some((g) => g.url.includes('/hair/long-messy.glb') && g.status === 200)).toBe(true);

  const color1 = page.getByTestId('hair-color-1');
  await color1.scrollIntoViewIfNeeded();
  await color1.click();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.hair?.color.toLowerCase()))
    .toBe(HAIR_SWATCHES[1]!.color.toLowerCase());

  const bald = page.getByTestId('hair-style-none');
  await bald.scrollIntoViewIfNeeded();
  await bald.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.hair?.style)).toBe('none');

  await waitFrames(page, 3);
  expect(glbs.length).toBeGreaterThanOrEqual(2);
  expect(glbs.every((g) => g.status === 200)).toBe(true);
  expect(failedRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('QOL-10: draped CC0 clothing presets, wearables, and Glasses/Hat removed from Props picker', async ({ page }) => {
  const { errors, glbs, failedRequests } = await boot(page);

  await openTab(page, 'body');
  await expandSection(page, 'section-clothing');

  // Sweater preset
  const sweaterBtn = page.getByTestId('clothing-preset-sweater');
  await sweaterBtn.scrollIntoViewIfNeeded();
  await sweaterBtn.click();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.clothing))
    .toMatchObject({ top: 'sweater', bottom: 'pants', outer: 'none' });
  await expect.poll(() => glbs.some((g) => g.url.includes('/clothing/sweater.glb') && g.status === 200)).toBe(true);
  await expect.poll(() => glbs.some((g) => g.url.includes('/clothing/pants.glb') && g.status === 200)).toBe(true);

  // Jacket preset
  const jacketBtn = page.getByTestId('clothing-preset-jacket');
  await jacketBtn.scrollIntoViewIfNeeded();
  await jacketBtn.click();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.clothing))
    .toMatchObject({ top: 'jacket', bottom: 'pants', outer: 'none' });
  await expect.poll(() => glbs.some((g) => g.url.includes('/clothing/jacket.glb') && g.status === 200)).toBe(true);

  // Skirt preset + swatch check
  const skirtBtn = page.getByTestId('clothing-preset-skirt');
  await skirtBtn.scrollIntoViewIfNeeded();
  await skirtBtn.click();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.clothing))
    .toMatchObject({ top: 'tee', bottom: 'skirt', outer: 'none' });
  await expect.poll(() => glbs.some((g) => g.url.includes('/clothing/skirt.glb') && g.status === 200)).toBe(true);
  const swatch2 = page.getByTestId('clothing-color-2');
  await swatch2.scrollIntoViewIfNeeded();
  await swatch2.click();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.clothing?.color.toLowerCase()))
    .toBe(CLOTHING_SWATCHES[2]!.color.toLowerCase());

  // Toggle Wearables ON: Glasses & Hat
  const glassesBtn = page.getByTestId('wearable-glasses');
  await glassesBtn.scrollIntoViewIfNeeded();
  await glassesBtn.click();
  await expect(glassesBtn).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.wearables?.glasses)).toBe(true);

  const hatBtn = page.getByTestId('wearable-hat');
  await hatBtn.scrollIntoViewIfNeeded();
  await hatBtn.click();
  await expect(hatBtn).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.wearables?.hat)).toBe(true);
  await expect.poll(() => glbs.some((g) => g.url.includes('/clothing/hat.glb') && g.status === 200)).toBe(true);

  // Confirm Glasses & Hat are no longer in the Scene → Props picker.
  await openTab(page, 'scene');
  const propsTab = page.getByTestId('add-tab-props');
  await propsTab.scrollIntoViewIfNeeded();
  await propsTab.click();
  await expect(propsTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('add-prop-glasses')).toHaveCount(0);
  await expect(page.getByTestId('add-prop-hat')).toHaveCount(0);
  const pickerText = await page.locator('.prop-picker-grid').innerText();
  expect(pickerText).not.toMatch(/\bglasses\b/i);
  expect(pickerText).not.toMatch(/\bhat\b/i);

  await waitFrames(page, 3);
  expect(glbs.every((g) => g.status === 200)).toBe(true);
  expect(failedRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('Body sliders: Breast, Gut, Glutes update doc and Body panel has no "Child" label', async ({ page }) => {
  const { errors } = await boot(page);
  await openTab(page, 'body');

  const breast = page.getByTestId('slider-body-breast');
  const gut = page.getByTestId('slider-body-gut');
  const glutes = page.getByTestId('slider-body-glutes');

  await breast.scrollIntoViewIfNeeded();
  await expect(breast).toBeVisible();
  await breast.fill('0.85');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body.breast)).toBeCloseTo(0.85, 2);

  await gut.scrollIntoViewIfNeeded();
  await expect(gut).toBeVisible();
  await gut.fill('0.75');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body.gut)).toBeCloseTo(0.75, 2);

  await glutes.scrollIntoViewIfNeeded();
  await expect(glutes).toBeVisible();
  await glutes.fill('0.3');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body.glutes)).toBeCloseTo(0.3, 2);

  const bodyText = await page.getByTestId('body-panel').innerText();
  expect(bodyText).not.toMatch(/\bchild\b/i);
  expect(errors).toEqual([]);
});

test('iPad Pro 12.9" portrait (1024x1366): collapsed top-right drawer with zero top-bar overlap or overflow', async ({
  page,
}) => {
  const IPAD_PRO_PORTRAIT = { width: 1024, height: 1366 };
  const { errors } = await boot(page, IPAD_PRO_PORTRAIT);

  // Reload cleanly at 1024x1366 so initial Zustand state picks portrait drawer mode.
  await page.reload();
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));

  const shell = page.getByTestId('app-shell');
  const drawer = page.getByTestId('inspector-panel');
  const toggle = page.getByTestId('inspector-toggle');

  await expect(shell).toHaveAttribute('data-layout', 'compact');
  await expect(drawer).toHaveAttribute('data-open', 'false');

  // Tap inspector toggle to slide drawer open below the top bar.
  await toggle.click();
  await expect(drawer).toHaveAttribute('data-open', 'true');
  await settled(page);

  const metrics = await page.evaluate(() => {
    const ids = ['btn-projects', 'btn-settings', 'btn-work-mode', 'btn-export', 'inspector-toggle'] as const;
    const controls = ids.map((id) => {
      const el = document.querySelector(`[data-testid="${id}"]`)!;
      const r = el.getBoundingClientRect();
      return { id, left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    });
    const headRect = document.querySelector('.inspector-head')!.getBoundingClientRect();
    const drawerRect = document.querySelector('.inspector-drawer')!.getBoundingClientRect();
    const scroller = document.querySelector('.panel-scroll') as HTMLElement;
    return {
      controls,
      head: {
        left: headRect.left,
        top: headRect.top,
        right: headRect.right,
        bottom: headRect.bottom,
      },
      drawer: {
        left: drawerRect.left,
        top: drawerRect.top,
        right: drawerRect.right,
        bottom: drawerRect.bottom,
      },
      docOverflow: document.documentElement.scrollWidth - window.innerWidth,
      panelOverflow: scroller.scrollWidth - scroller.clientWidth,
      vw: window.innerWidth,
    };
  });

  // Zero pairwise overlap among top-bar controls, and zero overlap with .inspector-head.
  const rectsOverlap = (
    a: { left: number; top: number; right: number; bottom: number },
    b: { left: number; top: number; right: number; bottom: number },
  ) => {
    const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return ox > 1 && oy > 1;
  };

  for (let i = 0; i < metrics.controls.length; i++) {
    const c = metrics.controls[i]!;
    expect(c.left, `${c.id} inside left`).toBeGreaterThanOrEqual(0);
    expect(c.right, `${c.id} inside right`).toBeLessThanOrEqual(metrics.vw + 0.5);
    expect(rectsOverlap(c, metrics.head), `${c.id} must not overlap .inspector-head`).toBe(false);
    expect(metrics.drawer.top, `drawer top below ${c.id} bottom`).toBeGreaterThanOrEqual(c.bottom - 1);
    for (let j = i + 1; j < metrics.controls.length; j++) {
      const other = metrics.controls[j]!;
      expect(rectsOverlap(c, other), `${c.id} must not overlap ${other.id}`).toBe(false);
    }
  }

  expect(metrics.drawer.left).toBeGreaterThanOrEqual(0);
  expect(metrics.drawer.right).toBeLessThanOrEqual(metrics.vw + 1);
  expect(metrics.docOverflow).toBeLessThanOrEqual(0);
  expect(metrics.panelOverflow).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

test('QOL-7: 3D Prop manipulation gizmo renders, drags cleanly, and restores in 1 Undo step', async ({ page }) => {
  const { errors } = await boot(page);

  await openTab(page, 'scene');
  const propsTab = page.getByTestId('add-tab-props');
  await propsTab.scrollIntoViewIfNeeded();
  await propsTab.click();
  await expect(propsTab).toHaveAttribute('aria-selected', 'true');

  const addCube = page.getByTestId('add-prop-cube');
  await addCube.scrollIntoViewIfNeeded();
  await addCube.click();

  const propId = await page.evaluate(() => {
    const d = window.__ripple!.getDoc();
    return d.order.find((id) => d.objects[id]?.kind === 'prop');
  });
  expect(propId).toBeTruthy();
  expect(await page.evaluate(() => window.__ripple!.getActiveObjectId())).toBe(propId);

  await closeDrawerIfPortrait(page);
  await waitFrames(page, 4);

  const gizmo = page.getByTestId('prop-gizmo');
  await expect(gizmo).toBeVisible();
  await expect(gizmo.locator('[data-prop-gizmo="free"]')).toBeVisible();
  await expect(gizmo.locator('[data-prop-gizmo="axis-x"]')).toBeVisible();
  await expect(gizmo.locator('[data-prop-gizmo="axis-y"]')).toBeVisible();
  await expect(gizmo.locator('[data-prop-gizmo="rot-y"]')).toBeVisible();

  const startPos = await page.evaluate(
    (id) => (window.__ripple!.getDoc().objects[id] as PropObject).position,
    propId!,
  );

  // Drag the X-axis arrow shaft along +X on screen.
  const arrowTip = await page.evaluate(() => {
    const line = document.querySelector<SVGLineElement>('[data-testid="prop-gizmo"] [data-prop-gizmo="axis-x"] line');
    if (!line) return null;
    const x1 = Number(line.getAttribute('x1'));
    const y1 = Number(line.getAttribute('y1'));
    const x2 = Number(line.getAttribute('x2'));
    const y2 = Number(line.getAttribute('y2'));
    return { x: (x1 + x2) * 0.5, y: (y1 + y2) * 0.5, dx: x2 - x1, dy: y2 - y1 };
  });
  expect(arrowTip).not.toBeNull();
  const len = Math.hypot(arrowTip!.dx, arrowTip!.dy) || 1;
  await touchDrag(
    page,
    { x: arrowTip!.x, y: arrowTip!.y },
    { x: arrowTip!.x + (arrowTip!.dx / len) * 90, y: arrowTip!.y + (arrowTip!.dy / len) * 90 },
    'touch',
  );
  await waitFrames(page, 3);

  const movedPos = await page.evaluate(
    (id) => (window.__ripple!.getDoc().objects[id] as PropObject).position,
    propId!,
  );
  expect(Math.abs(movedPos[0] - startPos[0])).toBeGreaterThan(0.05);

  // 1-step Undo restores the original position.
  await page.evaluate(() => window.__ripple!.undo());
  await expect
    .poll(() =>
      page.evaluate((id) => (window.__ripple!.getDoc().objects[id] as PropObject).position, propId!),
    )
    .toEqual(startPos);

  expect(errors).toEqual([]);
});

test('QOL-8: Cat IK handles (including gold hips & tail tip), Pin All Paws, drag-to-pose, and Clear Pins', async ({
  page,
}) => {
  const { errors } = await boot(page);

  await openTab(page, 'scene');
  const animalsTab = page.getByTestId('add-tab-animals');
  await animalsTab.scrollIntoViewIfNeeded();
  await animalsTab.click();
  await expect(animalsTab).toHaveAttribute('aria-selected', 'true');

  const addCat = page.getByTestId('add-animal-cat');
  await addCat.scrollIntoViewIfNeeded();
  await addCat.click();

  const catId = await page.evaluate(() => {
    const d = window.__ripple!.getDoc();
    return d.order.find((id) => {
      const o = d.objects[id];
      return o?.kind === 'animal' && o.species === 'cat';
    });
  });
  expect(catId).toBeTruthy();

  await closeDrawerIfPortrait(page);
  await page.waitForFunction((id) => !!window.__ripple!.getAnimalJointScreenPoint(id, 'hips'), catId!);
  await page.getByRole('button', { name: 'Frame subject', exact: true }).click();
  await page.waitForTimeout(350);
  await waitFrames(page, 4);

  // Verify animal-handles renders gold root hips + all 4 paws + head + tail tip (tail4).
  const handles = page.getByTestId('animal-handles');
  await expect(handles).toBeVisible();

  const hipsHandle = handles.getByTestId('animal-handle-hips');
  await expect(hipsHandle).toBeVisible();
  await expect(hipsHandle).toHaveAttribute('data-root', 'true');
  await expect(hipsHandle).toHaveAttribute('fill', '#f59e0b');

  for (const bone of ['frontLeftPaw', 'frontRightPaw', 'backLeftPaw', 'backRightPaw', 'head', 'tail4']) {
    await expect(handles.getByTestId(`animal-handle-${bone}`), `handle ${bone} should be visible`).toBeVisible();
  }

  // Open Pose tab -> Pin Paws & Feet -> Pin All Paws.
  await openTab(page, 'pose');
  await expandSection(page, 'section-animal-pins');
  const pinAll = page.getByTestId('animal-pin-all');
  await pinAll.scrollIntoViewIfNeeded();
  await expect(pinAll).toContainText('Pin All Paws');
  await pinAll.click();

  for (const paw of ['frontLeftPaw', 'frontRightPaw', 'backLeftPaw', 'backRightPaw']) {
    await expect(page.getByTestId(`animal-pin-btn-${paw}`)).toHaveAttribute('aria-pressed', 'true');
    await expect(handles.getByTestId(`animal-handle-${paw}`)).toHaveAttribute('data-pinned', 'true');
  }

  // Close drawer in portrait and drag the cat's head handle to pose via IK.
  await closeDrawerIfPortrait(page);
  await waitFrames(page, 3);

  const beforePose = await page.evaluate(
    (id) => JSON.stringify((window.__ripple!.getDoc().objects[id] as AnimalObject).pose),
    catId!,
  );
  const headPt = await page.evaluate(() => {
    const dot = document.querySelector<SVGCircleElement>('[data-testid="animal-handle-head"]');
    if (!dot) return null;
    return { x: Number(dot.getAttribute('cx')), y: Number(dot.getAttribute('cy')) };
  });
  expect(headPt).not.toBeNull();
  await touchDrag(page, headPt!, { x: headPt!.x + 70, y: headPt!.y - 55 }, 'touch');
  await waitFrames(page, 3);

  const afterPose = await page.evaluate(
    (id) => JSON.stringify((window.__ripple!.getDoc().objects[id] as AnimalObject).pose),
    catId!,
  );
  expect(afterPose).not.toBe(beforePose);

  // Clear Pins in Pose tab.
  await openTab(page, 'pose');
  await expandSection(page, 'section-animal-pins');
  const clearPins = page.getByTestId('animal-clear-pins');
  await clearPins.scrollIntoViewIfNeeded();
  await clearPins.click();

  for (const paw of ['frontLeftPaw', 'frontRightPaw', 'backLeftPaw', 'backRightPaw']) {
    await expect(page.getByTestId(`animal-pin-btn-${paw}`)).toHaveAttribute('aria-pressed', 'false');
    await expect(handles.getByTestId(`animal-handle-${paw}`)).toHaveAttribute('data-pinned', 'false');
  }

  expect(errors).toEqual([]);
});
