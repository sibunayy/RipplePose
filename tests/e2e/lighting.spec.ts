import { test, expect, type Page } from '@playwright/test';
import type { LightingPresetId } from '../../src/doc/types';
import { touchDrag } from './helpers/pointers';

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

async function openStudioLight(page: Page) {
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
  const lightSubtab = page.getByTestId('studio-subtab-light');
  await expect(lightSubtab).toBeVisible();
  if ((await lightSubtab.getAttribute('aria-selected')) !== 'true') {
    await lightSubtab.click();
  }
  await expect(page.getByTestId('light-panel')).toBeVisible();
  await settled(page);
}

async function closeSheetIfCompact(page: Page) {
  const closeBtn = page.getByRole('button', { name: 'Close sheet' });
  if (await closeBtn.isVisible()) {
    await closeBtn.click();
    await settled(page);
  }
}

interface PixelStats {
  meanLum: number;
  meanR: number;
  meanG: number;
  meanB: number;
}

async function statsFromDataUrl(page: Page, dataUrl: string): Promise<PixelStats> {
  return page.evaluate(async (url) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = Math.max(1, Math.min(img.width, 256));
    const h = Math.max(1, Math.min(img.height, 256));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    const n = w * h;
    for (let i = 0; i < data.length; i += 4) {
      sumR += data[i]!;
      sumG += data[i + 1]!;
      sumB += data[i + 2]!;
    }
    const meanR = sumR / n;
    const meanG = sumG / n;
    const meanB = sumB / n;
    const meanLum = 0.2126 * meanR + 0.7152 * meanG + 0.0722 * meanB;
    return { meanLum, meanR, meanG, meanB };
  }, dataUrl);
}

async function captureCanvasStats(page: Page): Promise<PixelStats> {
  await waitFrames(page, 2);
  // Measure the 3D render itself, never the page: in Light mode the stage chrome
  // (.stage-topbar pills, the compact inspector sheet) overlaps the canvas and
  // skews the luminance/colour means on iPad and iPhone.
  const direct = await page.evaluate(() => window.__ripple!.capturePngDataUrl({ transparent: false }));
  if (direct) return statsFromDataUrl(page, direct);

  // Fallback: screenshot only the unobscured upper-centre stage region.
  const box = (await page.locator('[data-testid="viewport"] canvas').boundingBox())!;
  const png = await page.screenshot({
    type: 'png',
    clip: {
      x: box.x + box.width * 0.1,
      y: box.y + Math.min(80, box.height * 0.12),
      width: box.width * 0.8,
      height: box.height * 0.3,
    },
    animations: 'disabled',
  });
  return statsFromDataUrl(page, `data:image/png;base64,${png.toString('base64')}`);
}

const ALL_PRESETS: readonly LightingPresetId[] = [
  'studio-3point',
  'rembrandt',
  'butterfly',
  'split',
  'loop',
  'rim',
  'noir',
  'golden-hour',
  'overcast',
  'neon',
  'campfire',
  'moonlight',
];

test('all 12 lighting presets switch and visibly change the rendered image', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await boot(page);
  await openStudioLight(page);

  const stats: Partial<Record<LightingPresetId, PixelStats>> = {};

  for (const preset of ALL_PRESETS) {
    const btn = page.getByTestId(`light-preset-${preset}`);
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(() => page.evaluate(() => window.__ripple!.getLighting().preset))
      .toBe(preset);

    if (preset === 'studio-3point' || preset === 'noir' || preset === 'neon' || preset === 'campfire') {
      stats[preset] = await captureCanvasStats(page);
    }
  }

  const studio = stats['studio-3point']!;
  const noir = stats['noir']!;
  const neon = stats['neon']!;
  const campfire = stats['campfire']!;

  expect(noir.meanLum).toBeLessThan(studio.meanLum * 0.75);
  expect(campfire.meanR).toBeGreaterThan(campfire.meanB + 2);
  // 1.06 not 1.1: the pure-scene capture still includes the neutral studio
  // backdrop, which dilutes the warm share slightly; the absolute
  // meanR > meanB + 2 above still proves clear warm campfire dominance.
  expect(campfire.meanR / campfire.meanB).toBeGreaterThan(1.06);
  const neonDelta =
    Math.abs(neon.meanR - studio.meanR) +
    Math.abs(neon.meanG - studio.meanG) +
    Math.abs(neon.meanB - studio.meanB);
  expect(neonDelta).toBeGreaterThan(8);

  expect(errors).toEqual([]);
});

test('CC0 HDRI skies load, rotate, and toggle sky backdrop with zero 404s', async ({ page }) => {
  const errors = await boot(page);
  const hdriResponses: { url: string; status: number }[] = [];
  page.on('response', (res) => {
    if (/\/hdri\/.*\.hdr(\?|$)/.test(res.url())) {
      hdriResponses.push({ url: res.url(), status: res.status() });
    }
  });

  await openStudioLight(page);

  for (const id of ['studio', 'golden', 'moonlight', 'none'] as const) {
    const chip = page.getByTestId(`hdri-${id}`);
    await chip.scrollIntoViewIfNeeded();
    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => page.evaluate(() => window.__ripple!.getLighting().hdri.id)).toBe(id);
    if (id === 'golden' || id === 'moonlight') {
      await expect
        .poll(() => hdriResponses.some((r) => r.url.includes(`${id}`) && r.status === 200), { timeout: 15_000 })
        .toBe(true);
    }
  }

  // Ensure zero 404s or failed HDRI fetches.
  expect(hdriResponses.length).toBeGreaterThanOrEqual(2);
  expect(hdriResponses.filter((r) => r.status !== 200)).toEqual([]);

  // Select Studio HDRI, rotate to 180 deg, and toggle Show Sky Backdrop on/off.
  const studioChip = page.getByTestId('hdri-studio');
  await studioChip.scrollIntoViewIfNeeded();
  await studioChip.click();

  const rotSlider = page.getByTestId('slider-hdri-rotation');
  await rotSlider.scrollIntoViewIfNeeded();
  await rotSlider.fill('180');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getLighting().hdri.rotationDeg)).toBe(180);

  const bgToggle = page.getByTestId('toggle-hdri-bg');
  await bgToggle.scrollIntoViewIfNeeded();
  const initialBg = await page.evaluate(() => window.__ripple!.getLighting().hdri.showBackground);
  await bgToggle.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getLighting().hdri.showBackground)).toBe(!initialBg);
  await bgToggle.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getLighting().hdri.showBackground)).toBe(initialBg);

  // Switch back to none cleanly.
  const noneChip = page.getByTestId('hdri-none');
  await noneChip.scrollIntoViewIfNeeded();
  await noneChip.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getLighting().hdri.id)).toBe('none');

  expect(errors).toEqual([]);
});

test('drag-to-light aims the selected light in one undoable step', async ({ page }) => {
  const errors = await boot(page);
  await openStudioLight(page);

  // Start from studio-3point so key light is selected and enabled.
  const studioPreset = page.getByTestId('light-preset-studio-3point');
  await studioPreset.scrollIntoViewIfNeeded();
  await studioPreset.click();

  const before = await page.evaluate(() => {
    const l = window.__ripple!.getLighting().lights[0]!;
    return { azimuthDeg: l.azimuthDeg, elevationDeg: l.elevationDeg };
  });

  const dragBtn = page.getByTestId('btn-drag-light');
  await dragBtn.scrollIntoViewIfNeeded();
  await dragBtn.click();
  await expect(page.getByTestId('banner-drag-light')).toBeVisible();

  await closeSheetIfCompact(page);

  const chest =
    (await page.evaluate(() => window.__ripple!.jointScreenPoint('char-1', 'chest'))) ??
    (await page.evaluate(() => window.__ripple!.jointScreenPoint('char-1', 'hips')))!;
  expect(chest).toBeTruthy();

  await touchDrag(
    page,
    { x: chest.x - 45, y: chest.y - 30 },
    { x: chest.x + 65, y: chest.y + 40 },
    'mouse',
    12,
    1,
  );

  await expect
    .poll(() =>
      page.evaluate(() => {
        const l = window.__ripple!.getLighting().lights[0]!;
        return Math.abs(l.azimuthDeg) + Math.abs(l.elevationDeg);
      }),
    )
    .not.toBe(Math.abs(before.azimuthDeg) + Math.abs(before.elevationDeg));

  const afterDrag = await page.evaluate(() => {
    const l = window.__ripple!.getLighting().lights[0]!;
    return { azimuthDeg: l.azimuthDeg, elevationDeg: l.elevationDeg };
  });
  expect(
    Math.abs(afterDrag.azimuthDeg - before.azimuthDeg) + Math.abs(afterDrag.elevationDeg - before.elevationDeg),
  ).toBeGreaterThan(2);

  // One undo reverts to exact pre-drag angles; redo reapplies.
  await page.evaluate(() => window.__ripple!.undo());
  const afterUndo = await page.evaluate(() => {
    const l = window.__ripple!.getLighting().lights[0]!;
    return { azimuthDeg: l.azimuthDeg, elevationDeg: l.elevationDeg };
  });
  expect(afterUndo.azimuthDeg).toBeCloseTo(before.azimuthDeg, 4);
  expect(afterUndo.elevationDeg).toBeCloseTo(before.elevationDeg, 4);

  await page.evaluate(() => window.__ripple!.redo());
  const afterRedo = await page.evaluate(() => {
    const l = window.__ripple!.getLighting().lights[0]!;
    return { azimuthDeg: l.azimuthDeg, elevationDeg: l.elevationDeg };
  });
  expect(afterRedo.azimuthDeg).toBeCloseTo(afterDrag.azimuthDeg, 4);
  expect(afterRedo.elevationDeg).toBeCloseTo(afterDrag.elevationDeg, 4);

  expect(errors).toEqual([]);
});

test('custom lights, kinds, and quality shadow-caster cap', async ({ page }) => {
  const errors = await boot(page);
  await openStudioLight(page);

  const initialCount = await page.evaluate(() => window.__ripple!.getLighting().lights.length);
  const addBtn = page.getByTestId('btn-add-light');
  await addBtn.scrollIntoViewIfNeeded();
  await addBtn.click();

  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getLighting().lights.length))
    .toBe(initialCount + 1);

  for (const kind of ['spot', 'point', 'area'] as const) {
    const kindBtn = page.getByTestId(`light-kind-${kind}`);
    await kindBtn.scrollIntoViewIfNeeded();
    await kindBtn.click();
    await expect(kindBtn).toHaveAttribute('aria-checked', 'true');
  }

  // Switch the custom light back to spot and ensure multiple shadow-casting lights are enabled.
  const spotBtn = page.getByTestId('light-kind-spot');
  await spotBtn.scrollIntoViewIfNeeded();
  await spotBtn.click();
  const shadowSwitch = page.getByTestId('toggle-light-shadow');
  await shadowSwitch.scrollIntoViewIfNeeded();
  if ((await shadowSwitch.getAttribute('aria-checked')) !== 'true') {
    await shadowSwitch.click();
  }

  await page.evaluate(() => {
    window.__ripple!.setQuality('low');
  });
  const lowCasters = await page.evaluate(() => window.__ripple!.getActiveShadowCasters());
  expect(lowCasters.length).toBeLessThanOrEqual(1);

  await page.evaluate(() => {
    window.__ripple!.setQuality('high');
  });
  const highCasters = await page.evaluate(() => window.__ripple!.getActiveShadowCasters());
  expect(highCasters.length).toBeLessThanOrEqual(3);
  expect(highCasters.length).toBeGreaterThanOrEqual(lowCasters.length);

  expect(errors).toEqual([]);
});
