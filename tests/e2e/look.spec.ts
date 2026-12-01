import { test, expect, type Page } from '@playwright/test';
import type { LookPresetId, ViewportStyle } from '../../src/doc/types';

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

async function openStudioSubtab(page: Page, sub: 'light' | 'camera' | 'look') {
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
  const subBtn = page.getByTestId(`studio-subtab-${sub}`);
  await expect(subBtn).toBeVisible();
  if ((await subBtn.getAttribute('aria-selected')) !== 'true') {
    await subBtn.click();
    await expect(subBtn).toHaveAttribute('aria-selected', 'true');
  }
  await expect(page.getByTestId(`${sub}-panel`)).toBeVisible();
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
  lumStdDev: number;
}

async function captureCanvasStats(page: Page): Promise<PixelStats> {
  await waitFrames(page, 3);
  const box = (await page.locator('[data-testid="viewport"] canvas').boundingBox())!;
  const png = await page.screenshot({
    type: 'png',
    clip: { x: box.x, y: box.y, width: box.width, height: box.height },
    animations: 'disabled',
  });
  const b64 = png.toString('base64');
  return page.evaluate(async (dataUrl) => {
    const img = new Image();
    img.src = dataUrl;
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
    const lums = new Float32Array(n);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      sumR += r;
      sumG += g;
      sumB += b;
      lums[p] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    const meanR = sumR / n;
    const meanG = sumG / n;
    const meanB = sumB / n;
    const meanLum = 0.2126 * meanR + 0.7152 * meanG + 0.0722 * meanB;
    let varSum = 0;
    for (let p = 0; p < n; p++) {
      const d = lums[p]! - meanLum;
      varSum += d * d;
    }
    return { meanLum, meanR, meanG, meanB, lumStdDev: Math.sqrt(varSum / n) };
  }, `data:image/png;base64,${b64}`);
}

const ALL_STYLES: readonly ViewportStyle[] = [
  'shaded',
  'clay',
  'toon',
  'line-art',
  'silhouette',
  'normals',
  'depth',
];

const ALL_PRESETS: readonly LookPresetId[] = [
  'cinematic',
  'noir',
  'comic-ink',
  'soft-portrait',
  'anime',
  'default',
];

test('fast path & composer lifecycle', async ({ page }) => {
  const errors = await boot(page);

  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getLookPipelineState()?.composerActive))
    .toBe(false);

  await openStudioSubtab(page, 'look');
  const lineArtBtn = page.getByTestId('look-style-line-art');
  await lineArtBtn.scrollIntoViewIfNeeded();
  await lineArtBtn.click();
  await expect(lineArtBtn).toHaveAttribute('aria-pressed', 'true');

  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getLookPipelineState()))
    .toMatchObject({
      composerActive: true,
      postFboActive: true,
      normalDepthActive: true,
    });

  const defaultPresetBtn = page.getByTestId('look-preset-default');
  await defaultPresetBtn.scrollIntoViewIfNeeded();
  await defaultPresetBtn.click();
  await expect(defaultPresetBtn).toHaveAttribute('aria-pressed', 'true');

  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getLookPipelineState()?.composerActive))
    .toBe(false);

  const info = await page.evaluate(() => window.__ripple!.getRendererInfo());
  expect(info.geometries).toBeGreaterThan(0);
  expect(info.programs).toBeGreaterThan(0);

  expect(errors).toEqual([]);
});

test('all 7 viewport styles render cleanly with visible pixel differences', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await boot(page);

  const stats: Partial<Record<ViewportStyle, PixelStats>> = {};

  for (const style of ALL_STYLES) {
    await openStudioSubtab(page, 'look');
    const btn = page.getByTestId(`look-style-${style}`);
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(() => page.evaluate(() => window.__ripple!.getLook().style))
      .toBe(style);

    await waitFrames(page, 2);
    await expect
      .poll(() => page.evaluate(() => window.__ripple!.countPaintedPixels()))
      .toBeGreaterThan(500);

    if (style === 'shaded' || style === 'line-art' || style === 'silhouette' || style === 'normals') {
      await closeSheetIfCompact(page);
      stats[style] = await captureCanvasStats(page);
    }
  }

  const shaded = stats['shaded']!;
  const lineArt = stats['line-art']!;
  const silhouette = stats['silhouette']!;
  const normals = stats['normals']!;

  // Line Art: bright paper + dark ink contrast.
  expect(lineArt.meanLum).toBeGreaterThan(170);
  expect(lineArt.lumStdDev).toBeGreaterThan(10);

  // Silhouette: clean figure silhouette against bright paper, distinct from shaded.
  expect(silhouette.meanLum).toBeGreaterThan(150);
  const silDelta =
    Math.abs(silhouette.meanR - shaded.meanR) +
    Math.abs(silhouette.meanG - shaded.meanG) +
    Math.abs(silhouette.meanB - shaded.meanB);
  expect(silDelta).toBeGreaterThan(15);

  // Normals: distinct RGB distribution from shaded & line-art.
  const normalsDelta =
    Math.abs(normals.meanR - shaded.meanR) +
    Math.abs(normals.meanG - shaded.meanG) +
    Math.abs(normals.meanB - shaded.meanB);
  expect(normalsDelta).toBeGreaterThan(10);

  expect(errors).toEqual([]);
});

test('all 6 built-in presets, custom IndexedDB preset CRUD, and undo/redo', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await boot(page);
  await openStudioSubtab(page, 'look');

  for (const preset of ALL_PRESETS) {
    const btn = page.getByTestId(`look-preset-${preset}`);
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(() => page.evaluate(() => window.__ripple!.getLook().preset))
      .toBe(preset);
  }

  // Switch to toon, then undo/redo reverts and reapplies in one step.
  const toonBtn = page.getByTestId('look-style-toon');
  await toonBtn.scrollIntoViewIfNeeded();
  await toonBtn.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getLook().style)).toBe('toon');

  await page.evaluate(() => window.__ripple!.undo());
  await expect.poll(() => page.evaluate(() => window.__ripple!.getLook().style)).toBe('shaded');

  await page.evaluate(() => window.__ripple!.redo());
  await expect.poll(() => page.evaluate(() => window.__ripple!.getLook().style)).toBe('toon');

  // Save a custom look preset ("My Ink Test") in IndexedDB.
  const savedLooksSummary = page.locator('summary', { hasText: 'My Saved Looks' });
  await savedLooksSummary.scrollIntoViewIfNeeded();
  await savedLooksSummary.click();

  const nameInput = page.getByTestId('custom-look-name');
  await nameInput.scrollIntoViewIfNeeded();
  await nameInput.fill('My Ink Test');
  await page.getByTestId('btn-save-custom-look').click();
  await expect(page.locator('.look-custom-preset-name', { hasText: 'My Ink Test' })).toBeVisible();

  // Reload and confirm custom preset persists in IndexedDB.
  await page.reload();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  await openStudioSubtab(page, 'look');
  await page.locator('summary', { hasText: 'My Saved Looks' }).click();

  const savedRow = page.locator('.look-custom-preset-row', { hasText: 'My Ink Test' });
  await expect(savedRow).toBeVisible();

  // Switch away to silhouette first, then apply the saved custom look (which has style: 'toon').
  const silBtn = page.getByTestId('look-style-silhouette');
  await silBtn.scrollIntoViewIfNeeded();
  await silBtn.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getLook().style)).toBe('silhouette');

  await savedRow.scrollIntoViewIfNeeded();
  await savedRow.locator('.look-custom-preset-apply').click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getLook().style)).toBe('toon');

  // Delete the custom preset cleanly.
  await savedRow.locator('.look-custom-preset-delete').click();
  await expect(savedRow).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('schema v4 to v5 IndexedDB autosave migration', async ({ page }) => {
  const errors = await boot(page);

  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const current = window.__ripple!.getDoc();
        const v4Doc = {
          schemaVersion: 4,
          order: current.order,
          objects: current.objects,
          camera: current.camera,
          lighting: current.lighting,
          posing: current.posing,
          environment: current.environment,
          grid: current.grid,
        };
        const req = indexedDB.open('keyval-store');
        req.onsuccess = () => {
          const tx = req.result.transaction('keyval', 'readwrite');
          tx.objectStore('keyval').put(v4Doc, 'ripplepose:autosave:v1');
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
  );

  await page.reload();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));

  const migrated = await page.evaluate(() => window.__ripple!.getDoc());
  expect(migrated.schemaVersion).toBe(5);
  expect(migrated.look.style).toBe('shaded');
  expect(migrated.look.preset).toBe('default');

  expect(errors).toEqual([]);
});

test('quick save PNG: viewfinder crop, transparent alpha, and 1-tap button', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await boot(page);

  // Set 1:1 viewfinder frame.
  await openStudioSubtab(page, 'camera');
  const frame11 = page.getByTestId('frame-preset-1:1');
  await frame11.scrollIntoViewIfNeeded();
  await frame11.click();
  await expect(page.getByTestId('viewfinder-frame')).toBeVisible();
  await waitFrames(page, 2);

  // Opaque PNG in 1:1 viewfinder crop.
  const opaque = await page.evaluate(() => window.__ripple!.capturePngData({ transparent: false }));
  expect(opaque).not.toBeNull();
  expect(opaque!.headerHex).toBe('89504e47');
  expect(opaque!.byteLength).toBeGreaterThan(1000);
  expect(Math.abs(opaque!.width / opaque!.height - 1)).toBeLessThan(0.04);
  expect(opaque!.hasTransparentPixels).toBe(false);

  // Transparent PNG in Shaded.
  const shadedTrans = await page.evaluate(() => window.__ripple!.capturePngData({ transparent: true }));
  expect(shadedTrans).not.toBeNull();
  expect(shadedTrans!.headerHex).toBe('89504e47');
  expect(shadedTrans!.hasTransparentPixels).toBe(true);

  // Transparent PNG in Line Art.
  await openStudioSubtab(page, 'look');
  const lineArtBtn = page.getByTestId('look-style-line-art');
  await lineArtBtn.scrollIntoViewIfNeeded();
  await lineArtBtn.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getLook().style)).toBe('line-art');
  await waitFrames(page, 2);

  const lineArtTrans = await page.evaluate(() => window.__ripple!.capturePngData({ transparent: true }));
  expect(lineArtTrans).not.toBeNull();
  expect(lineArtTrans!.headerHex).toBe('89504e47');
  expect(lineArtTrans!.hasTransparentPixels).toBe(true);

  // 1-tap quick-save-png toolbar button.
  await closeSheetIfCompact(page);
  const quickSaveBtn = page.getByTestId('quick-save-png');
  await expect(quickSaveBtn).toBeVisible();
  await quickSaveBtn.click();
  await expect(page.getByText('PNG saved')).toBeVisible({ timeout: 15_000 });

  expect(errors).toEqual([]);
});

test('WebGL context loss recovery while in Line Art / Comic Ink', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await boot(page);

  await openStudioSubtab(page, 'look');
  const comicInkBtn = page.getByTestId('look-preset-comic-ink');
  await comicInkBtn.scrollIntoViewIfNeeded();
  await comicInkBtn.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getLook().style)).toBe('line-art');
  await waitFrames(page, 2);

  await page.evaluate(() => window.__ripple!.loseContext());
  const overlay = page.getByRole('status').filter({ hasText: 'Restoring view…' });
  await expect(overlay).toBeVisible();
  await page.evaluate(() => window.__ripple!.restoreContext());
  await expect(overlay).toBeHidden();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));

  await expect
    .poll(() => page.evaluate(() => window.__ripple!.countPaintedPixels()), { timeout: 30_000 })
    .toBeGreaterThan(0);

  expect(errors).toEqual([]);
});
