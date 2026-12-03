import { test, expect, type Page } from '@playwright/test';
import { CLOTHING_SWATCHES } from '../../src/doc/defaults';
import type { AnimalObject, CameraState } from '../../src/doc/types';
import { canvasCenter, pinch, touchDrag } from './helpers/pointers';
import {
  closeInspector,
  expandSection,
  openInspector,
  openSceneAdd,
  openSceneSubTab,
  openStudio,
  openStyleSubTab,
  openTab,
  settled,
} from './helpers/ui';

test.describe.configure({ timeout: 90_000 });

/** Boots the app with test hooks and collects every console error and page error. */
async function boot(page: Page, size?: { width: number; height: number }) {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  if (size) await page.setViewportSize(size);
  await page.goto('./?e2e');
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  return errors;
}

const doc = (page: Page) => page.evaluate(() => window.__ripple!.getDoc());
const camState = (page: Page): Promise<CameraState> => page.evaluate(() => window.__ripple!.getCameraState());

const PORTRAIT_IPAD = { width: 834, height: 1194 };

test('portrait drawer, Work/Preview toggle and Settings camera smoothing', async ({ page }) => {
  const errors = await boot(page, PORTRAIT_IPAD);
  const panel = page.getByTestId('inspector-panel');
  const toggle = page.getByTestId('inspector-toggle');

  // #6: collapsed on load in portrait, with a big top-right toggle.
  await expect(panel).toHaveAttribute('data-open', 'false');
  const box = (await toggle.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(48);
  expect(box.height).toBeGreaterThanOrEqual(48);
  expect(box.x + box.width).toBeGreaterThan(PORTRAIT_IPAD.width - 40);
  expect(box.y).toBeLessThan(80);

  await toggle.click();
  await expect(panel).toHaveAttribute('data-open', 'true');
  await settled(page);
  const open = await page.evaluate(() => {
    const r = document.querySelector('[data-testid="inspector-panel"]')!.getBoundingClientRect();
    const scroller = document.querySelector('.panel-scroll') as HTMLElement;
    return {
      left: r.left,
      right: r.right,
      docOverflow: document.documentElement.scrollWidth - window.innerWidth,
      panelOverflow: scroller.scrollWidth - scroller.clientWidth,
      vw: window.innerWidth,
    };
  });
  expect(open.left).toBeGreaterThanOrEqual(0);
  expect(open.right).toBeLessThanOrEqual(open.vw + 1);
  expect(open.docOverflow).toBeLessThanOrEqual(0);
  expect(open.panelOverflow).toBeLessThanOrEqual(1);

  await toggle.click();
  await expect(panel).toHaveAttribute('data-open', 'false');

  // #76: Work / Preview.
  const work = page.getByTestId('btn-work-mode');
  const qualityBefore = await page.evaluate(() => window.__ripple!.getQuality());
  expect(await page.evaluate(() => window.__ripple!.getWorkMode())).toBe(false);
  await work.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getWorkMode())).toBe(true);
  expect(await page.evaluate(() => window.__ripple!.getQuality())).toBe('low');
  await expect(work).toHaveAttribute('aria-pressed', 'true');
  await work.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getWorkMode())).toBe(false);
  expect(await page.evaluate(() => window.__ripple!.getQuality())).toBe(qualityBefore);

  // #75 / #2: Settings cog, camera smoothing survives a reload.
  await page.getByTestId('btn-settings').click();
  await expect(page.getByTestId('settings-modal')).toBeVisible();
  const easing = page.getByTestId('setting-camera-easing');
  const easingBefore = (await easing.getAttribute('aria-checked')) === 'true';
  await easing.click();
  await expect(easing).toHaveAttribute('aria-checked', String(!easingBefore));
  await page.reload();
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.getByTestId('btn-settings').click();
  const easingAfter = page.getByTestId('setting-camera-easing');
  await expect(easingAfter).toHaveAttribute('aria-checked', String(!easingBefore));
  await easingAfter.click(); // restore
  await expect(easingAfter).toHaveAttribute('aria-checked', String(easingBefore));
  await page.getByTestId('settings-modal-close').click();
  await expect(page.getByTestId('settings-modal')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Body sex, breast, gut and glutes, clothing presets, and the six cat poses', async ({ page }) => {
  const errors = await boot(page);

  // #7: Figure type + Breast / Gut / Glutes.
  await openTab(page, 'body');
  await page.getByTestId('body-sex-female').click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body.sex)).toBe(0);
  await page.getByTestId('body-sex-male').click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body.sex)).toBe(1);
  await page.getByTestId('body-sex-female').click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body.sex)).toBe(0);

  await page.getByTestId('slider-body-breast').scrollIntoViewIfNeeded();
  await page.getByTestId('slider-body-breast').fill('0.8');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body.breast)).toBeCloseTo(0.8, 2);
  await page.getByTestId('slider-body-gut').scrollIntoViewIfNeeded();
  await page.getByTestId('slider-body-gut').fill('0.7');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body.gut)).toBeCloseTo(0.7, 2);
  await page.getByTestId('slider-body-glutes').scrollIntoViewIfNeeded();
  await page.getByTestId('slider-body-glutes').fill('0.2');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body.glutes)).toBeCloseTo(0.2, 2);

  // QOL-6 / QOL-10: outfit preset + swatch inside Selected -> Style -> Clothes.
  await openStyleSubTab(page, 'clothes');
  const preset = page.getByTestId('clothing-preset-sweater');
  await preset.scrollIntoViewIfNeeded();
  await preset.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.clothing?.top)).toBe('sweater');
  const swatchIdx = 4;
  const swatch = page.getByTestId(`clothing-color-${swatchIdx}`);
  await swatch.scrollIntoViewIfNeeded();
  await swatch.click();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.clothing?.color.toLowerCase()))
    .toBe(CLOTHING_SWATCHES[swatchIdx]!.color.toLowerCase());
  const clothed = await page.evaluate(() => window.__ripple!.getCharacter('char-1')!.clothing);
  expect(clothed?.top).toBe('sweater');
  expect(clothed?.bottom).toBe('pants');

  // #29: all six cat poses are offered, and the new ones really move the cat.
  await openSceneAdd(page, 'animals');
  await page.getByTestId('add-animal-cat').click();
  const catId = await page.evaluate(() => {
    const d = window.__ripple!.getDoc();
    return d.order.find((id) => {
      const o = d.objects[id];
      return o?.kind === 'animal' && o.species === 'cat';
    });
  });
  expect(catId).toBeTruthy();
  const ids = ['standing', 'walking', 'alert', 'sitting', 'sleepingUpsideDown', 'running'];
  for (const id of ids) await expect(page.getByTestId(`animal-preset-${id}`)).toHaveCount(1);
  await expect(page.getByTestId('animal-preset-sitting')).toContainText('Sitting');
  await expect(page.getByTestId('animal-preset-sleepingUpsideDown')).toContainText('Sleeping Upside Down');
  await expect(page.getByTestId('animal-preset-running')).toContainText('Running');
  const poseOf = () => page.evaluate((id) => JSON.stringify((window.__ripple!.getDoc().objects[id] as AnimalObject).pose), catId!);
  const standing = await poseOf();
  for (const id of ['sitting', 'sleepingUpsideDown', 'running']) {
    const btn = page.getByTestId(`animal-preset-${id}`);
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
    await expect.poll(poseOf).not.toBe(standing);
  }
  expect(errors).toEqual([]);
});

test('Outliner batch delete keeps the character; a saved pose survives reload', async ({ page }) => {
  const errors = await boot(page);

  // #31: add two props, tick both, delete them together.
  await openSceneAdd(page, 'props');
  await page.getByTestId('add-prop-cube').click();
  await openSceneAdd(page, 'props');
  await page.getByTestId('add-prop-sphere').click();
  const propIds = await page.evaluate(() => {
    const d = window.__ripple!.getDoc();
    return d.order.filter((id) => d.objects[id]?.kind === 'prop');
  });
  expect(propIds).toHaveLength(2);
  await openSceneSubTab(page, 'layers');
  for (const id of propIds) {
    const check = page.getByTestId(`outliner-check-${id}`);
    await check.scrollIntoViewIfNeeded();
    await check.click();
    await expect(check).toHaveAttribute('aria-pressed', 'true');
  }
  const batchDelete = page.getByTestId('outliner-batch-delete-btn');
  await batchDelete.scrollIntoViewIfNeeded();
  await expect(batchDelete).toContainText('(2)');
  await batchDelete.click();
  await expect.poll(async () => (await doc(page)).order.some((id) => propIds.includes(id))).toBe(false);
  const after = await doc(page);
  expect(after.objects['char-1']?.kind).toBe('character');
  expect(after.order).toContain('char-1');

  // #22: a saved custom pose is still there after a reload.
  await page.evaluate(() => window.__ripple!.rotateBone('char-1', 'leftUpperArm', [0, 0, 0.5, 0.8660254]));
  await openTab(page, 'library');
  await page.getByTestId('btn-save-pose').click();
  await page.getByLabel('Pose name').fill('Phase Nine Stance');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.reload();
  await expect(page.getByTestId('viewport')).toBeVisible();
  await openTab(page, 'library');
  await page.getByRole('group', { name: 'Pose categories' }).getByRole('button', { name: 'Saved', exact: true }).click();
  await expect(page.locator('.pose-card', { hasText: 'Phase Nine Stance' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('orthographic orbit stays visible, DOF roll-off, and the export file-size readout', async ({ page }) => {
  const errors = await boot(page);

  await openStudio(page, 'camera', 'focus');
  // #43: Focus roll-off lives in the Depth of Field section and writes to the doc.
  await expandSection(page, 'section-camera-dof');
  const rolloff = page.getByTestId('slider-dof-rolloff');
  await rolloff.scrollIntoViewIfNeeded();
  await rolloff.fill('0.8');
  await expect.poll(async () => (await doc(page)).camera.dof.rolloff).toBeCloseTo(0.8, 2);

  // #38: orthographic orbit / zoom must keep drawing the figure.
  await openStudio(page, 'camera', 'lens');
  const orthoBtn = page.getByTestId('proj-orthographic');
  await orthoBtn.scrollIntoViewIfNeeded();
  await orthoBtn.click();
  await expect.poll(async () => (await camState(page)).projection).toBe('orthographic');
  await closeInspector(page);
  const before = await camState(page);
  const c = await canvasCenter(page);
  const from = { x: c.x * 0.25, y: c.y * 0.5 };
  await touchDrag(page, from, { x: from.x + 160, y: from.y });
  await pinch(page, { x: c.x, y: c.y * 0.5 }, 240, 110);
  await expect
    .poll(async () => {
      const now = await camState(page);
      return (
        Math.abs(now.position[0] - before.position[0]) +
        Math.abs(now.position[2] - before.position[2]) +
        Math.abs(now.orthoHeight - before.orthoHeight)
      );
    })
    .toBeGreaterThan(0.05);
  expect((await camState(page)).projection).toBe('orthographic');
  const dataUrl = await page.evaluate(() => window.__ripple!.capturePngDataUrl());
  expect(dataUrl).toMatch(/^data:image\/png/);
  const covered = await page.evaluate(async (url) => {
    const img = new Image();
    img.src = url!;
    await img.decode();
    const cv = document.createElement('canvas');
    cv.width = img.width;
    cv.height = img.height;
    const ctx = cv.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, cv.width, cv.height).data;
    const [r0, g0, b0] = [px[0]!, px[1]!, px[2]!];
    let diff = 0;
    for (let i = 0; i < px.length; i += 16) {
      if (Math.abs(px[i]! - r0) + Math.abs(px[i + 1]! - g0) + Math.abs(px[i + 2]! - b0) > 24) diff++;
    }
    return diff / (px.length / 16);
  }, dataUrl);
  expect(covered).toBeGreaterThan(0.005);

  // #55: the export modal shows the estimated file size next to the RAM figure.
  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('export-modal')).toBeVisible();
  const size = page.getByTestId('export-file-size');
  await expect(size).toContainText('Est. file');
  await expect(size).toContainText('RAM');
  await page.getByTestId('export-modal-close').click();
  expect(errors).toEqual([]);
});

test('pose and hand thumbnails are real 3D cutouts', async ({ page }) => {
  const errors = await boot(page);

  await openTab(page, 'hands');
  await page.locator('.hand-thumb3d').first().scrollIntoViewIfNeeded();
  const handImg = page.locator('.hand-thumb3d img.pose-thumb-img').first();
  await expect(handImg).toBeAttached({ timeout: 45_000 });
  await expect(handImg).toHaveAttribute('src', /^data:image\//);

  await openTab(page, 'library');
  await page.locator('.pose-thumb3d').first().scrollIntoViewIfNeeded();
  const poseImg = page.locator('.pose-thumb3d img.pose-thumb-img').first();
  await expect(poseImg).toBeAttached({ timeout: 45_000 });
  await expect(poseImg).toHaveAttribute('src', /^data:image\//);
  expect(errors).toEqual([]);
});

for (const size of [
  { width: 375, height: 667 },
  { width: 420, height: 1180 },
  { width: 507, height: 1180 },
]) {
  test(`top bar does not overlap or overflow at ${size.width}x${size.height}`, async ({ page }) => {
    const errors = await boot(page, size);
    const ids = ['btn-projects', 'btn-settings', 'btn-work-mode', 'btn-export', 'inspector-toggle'];
    const boxes = [] as { id: string; x: number; y: number; w: number; h: number }[];
    for (const id of ids) {
      const b = await page.getByTestId(id).boundingBox();
      expect(b, `${id} is visible`).not.toBeNull();
      boxes.push({ id, x: b!.x, y: b!.y, w: b!.width, h: b!.height });
    }
    for (const b of boxes) {
      expect(b.w, `${b.id} width >= 44`).toBeGreaterThanOrEqual(44);
      expect(b.h, `${b.id} height >= 44`).toBeGreaterThanOrEqual(44);
      expect(b.x, `${b.id} left edge`).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w, `${b.id} right edge`).toBeLessThanOrEqual(size.width + 0.5);
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        expect(overlapX > 1 && overlapY > 1, `${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    // The drawer still fits without sideways scrolling.
    await openInspector(page);
    const overflow = await page.evaluate(() => {
      const scroller = document.querySelector('.panel-scroll') as HTMLElement;
      return {
        doc: document.documentElement.scrollWidth - window.innerWidth,
        panel: scroller.scrollWidth - scroller.clientWidth,
      };
    });
    expect(overflow.doc).toBeLessThanOrEqual(0);
    expect(overflow.panel).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });
}
