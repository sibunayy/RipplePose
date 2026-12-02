import { test, expect, type Page } from '@playwright/test';
import { initializeCanvas, readPsd, type Layer } from 'ag-psd';
import { strFromU8, unzipSync } from 'fflate';

initializeCanvas(
  () => {
    throw new Error('Canvas not available in Node test runner');
  },
  (width, height) =>
    ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
      colorSpace: 'srgb',
    }) as unknown as ImageData,
);

test.describe.configure({ timeout: 120_000 });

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

function findLayerByName(layers: Layer[] | undefined, name: string): Layer | undefined {
  if (!layers) return undefined;
  for (const layer of layers) {
    if (layer.name === name) return layer;
    if (layer.children) {
      const found = findLayerByName(layer.children, name);
      if (found) return found;
    }
  }
  return undefined;
}

function countOpaquePixels(layer: Layer | undefined): number {
  const data = layer?.imageData?.data;
  if (!data) return 0;
  let count = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i]! > 0) count++;
  }
  return count;
}

async function openExportModal(page: Page) {
  // Export lives in the top bar on every layout.
  const topBarExport = page.getByTestId('btn-export');
  await expect(topBarExport).toBeVisible();
  const box = (await topBarExport.boundingBox())!;
  expect(box.width, 'btn-export width >= 44').toBeGreaterThanOrEqual(44);
  expect(box.height, 'btn-export height >= 44').toBeGreaterThanOrEqual(44);
  await topBarExport.click();
  await expect(page.getByTestId('export-modal')).toBeVisible();
  await settled(page);
}

test('single PNG 2x tiled upscale & 1x JPG export with zero GL leaks', async ({ page }) => {
  const errors = await boot(page);
  // Let Character 1's default hair GLB finish fetching, binding, and uploading its geometry
  // before taking the baseline GPU resource snapshot.
  await page.waitForLoadState('networkidle');
  await waitFrames(page, 6);

  const beforeInfo = await page.evaluate(() => window.__ripple!.getRendererInfo());

  await page.evaluate(() => {
    window.__ripple!.setCameraFrame({ preset: 'custom', widthPx: 640, heightPx: 360 });
  });
  await waitFrames(page, 2);

  const pngRes = await page.evaluate(() =>
    window.__ripple!.runExportData({
      mode: 'image',
      format: 'png',
      scale: 2,
      transparent: true,
      isolation: 'occluded',
      passes: [],
      jpgQuality: 0.92,
    }),
  );

  expect(pngRes).not.toBeNull();
  expect(pngRes!.width).toBe(1280);
  expect(pngRes!.height).toBe(720);
  expect(pngRes!.byteLength).toBeGreaterThan(2000);
  expect(pngRes!.bytes.slice(0, 4)).toEqual([0x89, 0x50, 0x4e, 0x47]);

  const jpgRes = await page.evaluate(() =>
    window.__ripple!.runExportData({
      mode: 'image',
      format: 'jpg',
      scale: 1,
      transparent: false,
      isolation: 'occluded',
      passes: [],
      jpgQuality: 0.92,
    }),
  );

  expect(jpgRes).not.toBeNull();
  expect(jpgRes!.width).toBe(640);
  expect(jpgRes!.height).toBe(360);
  expect(jpgRes!.byteLength).toBeGreaterThan(1000);
  expect(jpgRes!.bytes.slice(0, 3)).toEqual([0xff, 0xd8, 0xff]);

  const afterInfo = await page.evaluate(() => window.__ripple!.getRendererInfo());
  expect(afterInfo.geometries).toBeLessThanOrEqual(beforeInfo.geometries);
  expect(afterInfo.textures).toBeLessThanOrEqual(beforeInfo.textures);

  expect(errors).toEqual([]);
});

test('layered PSD stack, Occluded vs Full isolation, and all 7 Extra Passes', async ({ page }) => {
  const errors = await boot(page);

  const setup = await page.evaluate(() => {
    const r = window.__ripple!;
    const char2Id = r.addCharacter();
    if (char2Id) {
      r.setObjectTransform(char2Id, { position: [0.1, 0, -0.8] });
    }
    const propId = r.addProp('sword', [0.55, 0.8, -0.2]);
    r.setCameraFrame({ preset: 'custom', widthPx: 320, heightPx: 256 });
    const doc = r.getDoc();
    return {
      char2Id,
      propId,
      char2Name: char2Id ? doc.objects[char2Id]?.name : null,
      propName: propId ? doc.objects[propId]?.name : null,
    };
  });

  expect(setup.char2Id).toBeTruthy();
  expect(setup.propId).toBeTruthy();

  await page.waitForFunction(
    (id) => !!window.__ripple?.jointScreenPoint(id!, 'hips'),
    setup.char2Id,
  );
  await waitFrames(page, 3);

  const occludedRes = await page.evaluate(() =>
    window.__ripple!.runExportData({
      mode: 'psd',
      format: 'png',
      scale: 1,
      transparent: false,
      isolation: 'occluded',
      passes: ['line-art', 'shadows', 'ao', 'lighting', 'depth', 'normals', 'colour-id'],
      jpgQuality: 0.92,
    }),
  );

  expect(occludedRes).not.toBeNull();
  expect(occludedRes!.bytes.slice(0, 4)).toEqual([0x38, 0x42, 0x50, 0x53]); // 8BPS

  const occludedPsd = readPsd(new Uint8Array(occludedRes!.bytes), { useImageData: true });
  expect(occludedPsd.width).toBe(320);
  expect(occludedPsd.height).toBe(256);

  const topChildren = occludedPsd.children ?? [];
  expect(topChildren.length).toBeGreaterThanOrEqual(4);
  expect(topChildren[0]!.name).toBe('Backdrop');
  expect(findLayerByName(topChildren, 'Extra Passes')).toBeUndefined();

  // Backdrop folder has base Backdrop at bottom + 5 clipped passes above (no Line Art / Colour ID)
  const backdropFolder = topChildren[0]!;
  const backdropChildren = backdropFolder.children ?? [];
  expect(backdropChildren.map((c) => c.name)).toEqual([
    'Backdrop',
    'Shadows',
    'Ambient Occlusion',
    'Lighting',
    'Depth',
    'Normals',
  ]);
  expect(!!backdropChildren[0]!.clipping).toBe(false);
  for (const clippedBackdropPass of backdropChildren.slice(1)) {
    expect(clippedBackdropPass.clipping, `Backdrop ${clippedBackdropPass.name} clipping`).toBe(true);
  }

  for (const objName of ['Character 1', setup.char2Name!, setup.propName!]) {
    const objFolder = findLayerByName(topChildren, objName);
    expect(objFolder, `${objName} folder exists`).toBeDefined();
    const objChildren = objFolder!.children ?? [];
    expect(objChildren.map((c) => c.name)).toEqual([
      objName,
      'Shadows',
      'Ambient Occlusion',
      'Lighting',
      'Depth',
      'Normals',
      'Colour ID',
      'Line Art',
    ]);

    const baseLayer = objChildren[0]!;
    expect(!!baseLayer.clipping, `${objName} base clipping`).toBe(false);

    const byPassName = new Map(objChildren.slice(1).map((l) => [l.name, l]));
    for (const name of ['Line Art', 'Shadows', 'Ambient Occlusion']) {
      const layer = byPassName.get(name);
      expect(layer, `${objName} pass ${name} exists`).toBeDefined();
      expect(layer!.blendMode, `${objName} ${name} blendMode`).toBe('multiply');
      expect(!!layer!.hidden, `${objName} ${name} visible by default`).toBe(false);
    }
    for (const name of ['Lighting', 'Depth', 'Normals', 'Colour ID']) {
      const layer = byPassName.get(name);
      expect(layer, `${objName} pass ${name} exists`).toBeDefined();
      expect(!!layer!.hidden, `${objName} ${name} hidden by default`).toBe(true);
    }
    for (const name of ['Shadows', 'Ambient Occlusion', 'Lighting', 'Depth', 'Normals', 'Colour ID']) {
      expect(byPassName.get(name)!.clipping, `${objName} ${name} clipping`).toBe(true);
    }
    expect(!!byPassName.get('Line Art')!.clipping, `${objName} Line Art unclipped`).toBe(false);
  }

  // Per-object Line Art isolation: Character 1 and Sword each have their own distinct Line Art pixels.
  const char1Folder = findLayerByName(topChildren, 'Character 1')!;
  const propFolder = findLayerByName(topChildren, setup.propName!)!;
  const char1LineArt = char1Folder.children!.find((c) => c.name === 'Line Art')!;
  const propLineArt = propFolder.children!.find((c) => c.name === 'Line Art')!;
  expect(countOpaquePixels(char1LineArt)).toBeGreaterThan(0);
  expect(countOpaquePixels(propLineArt)).toBeGreaterThan(0);
  expect(countOpaquePixels(char1LineArt)).not.toBe(countOpaquePixels(propLineArt));

  // Full isolation vs Occluded isolation: back character should have more (or equal) opaque pixels in Full.
  const fullRes = await page.evaluate(() =>
    window.__ripple!.runExportData({
      mode: 'psd',
      format: 'png',
      scale: 1,
      transparent: false,
      isolation: 'full',
      passes: [],
      jpgQuality: 0.92,
    }),
  );
  expect(fullRes).not.toBeNull();
  const fullPsd = readPsd(new Uint8Array(fullRes!.bytes), { useImageData: true });

  const occludedChar2Base = findLayerByName(occludedPsd.children, setup.char2Name!)!.children![0];
  const fullChar2Base = findLayerByName(fullPsd.children, setup.char2Name!);
  const occludedChar2Px = countOpaquePixels(occludedChar2Base);
  const fullChar2Px = countOpaquePixels(fullChar2Base);
  expect(fullChar2Px).toBeGreaterThan(0);
  expect(occludedChar2Px).toBeLessThan(fullChar2Px);

  expect(errors).toEqual([]);
});

test('PNG Layers ZIP + manifest Colour-ID Legend with transparent backdrop omitted', async ({ page }) => {
  const errors = await boot(page);

  await page.evaluate(() => {
    window.__ripple!.addProp('sphere', [0.6, 0.5, 0]);
    window.__ripple!.setCameraFrame({ preset: 'custom', widthPx: 320, heightPx: 256 });
  });
  await waitFrames(page, 2);

  const zipRes = await page.evaluate(() =>
    window.__ripple!.runExportData({
      mode: 'zip',
      format: 'png',
      scale: 1,
      transparent: true,
      isolation: 'occluded',
      passes: ['line-art', 'colour-id'],
      jpgQuality: 0.92,
    }),
  );

  expect(zipRes).not.toBeNull();
  const archive = unzipSync(new Uint8Array(zipRes!.bytes));
  const filenames = Object.keys(archive);

  expect(filenames).toContain('manifest.json');
  expect(filenames.some((f) => /backdrop/i.test(f))).toBe(false);

  const pngFiles = filenames.filter((f) => f.endsWith('.png'));
  expect(pngFiles.length).toBe(6); // 2 scene objects * (base + 2 per-object passes)
  for (const name of pngFiles) {
    const bytes = archive[name]!;
    expect(Array.from(bytes.slice(0, 4)), `${name} PNG magic`).toEqual([0x89, 0x50, 0x4e, 0x47]);
  }

  const manifest = JSON.parse(strFromU8(archive['manifest.json']!)) as {
    width: number;
    height: number;
    transparent: boolean;
    colourIdLegend?: Array<{ objectId: string; name: string; kind: string; hex: string }>;
  };
  expect(manifest.width).toBe(320);
  expect(manifest.height).toBe(256);
  expect(manifest.transparent).toBe(true);
  expect(manifest.colourIdLegend).toBeDefined();
  expect(manifest.colourIdLegend!.length).toBe(2);
  for (const entry of manifest.colourIdLegend!) {
    expect(entry.hex).toMatch(/^#[0-9a-f]{6}$/i);
  }

  expect(errors).toEqual([]);
});

test('export sheet UI, iPad memory safeguard (Fit to iPad Safe Size), and >=44x44 touch targets', async ({
  page,
}) => {
  const errors = await boot(page);

  const projectsBtn = page.getByTestId('btn-projects');
  await expect(projectsBtn).toBeVisible();
  const projectsBox = (await projectsBtn.boundingBox())!;
  expect(projectsBox.width, 'btn-projects width >= 44').toBeGreaterThanOrEqual(44);
  expect(projectsBox.height, 'btn-projects height >= 44').toBeGreaterThanOrEqual(44);

  await page.evaluate(() => {
    window.__ripple!.setCameraFrame({ preset: 'a4-portrait', widthPx: 2480, heightPx: 3508 });
  });

  await openExportModal(page);

  const modal = page.getByTestId('export-modal');
  const overflow = await modal.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);

  const controlIds = [
    'export-modal-close',
    'export-mode-image',
    'export-mode-psd',
    'export-mode-zip',
    'export-scale-1',
    'export-scale-2',
    'export-scale-4',
    'export-run',
  ];
  for (const id of controlIds) {
    const el = page.getByTestId(id);
    await expect(el).toBeVisible();
    const box = (await el.boundingBox())!;
    expect(box.width, `${id} width >= 44`).toBeGreaterThanOrEqual(44);
    expect(box.height, `${id} height >= 44`).toBeGreaterThanOrEqual(44);
  }

  // Select Layered PSD + 4x on A4 Portrait -> triggers memory safeguard warning/block + Fit Safe button.
  await page.getByTestId('export-mode-psd').click();
  await page.getByTestId('export-scale-4').click();

  const budgetCard = page.getByTestId('export-budget-card');
  await expect(budgetCard).not.toHaveAttribute('data-level', 'ok');

  const fitSafeBtn = page.getByTestId('export-fit-safe');
  await expect(fitSafeBtn).toBeVisible();
  const fitBox = (await fitSafeBtn.boundingBox())!;
  expect(fitBox.width).toBeGreaterThanOrEqual(44);
  expect(fitBox.height).toBeGreaterThanOrEqual(44);

  await fitSafeBtn.click();
  await expect(page.getByTestId('export-scale-4')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('export-run')).toBeEnabled();

  await page.getByTestId('export-modal-close').click();
  await expect(modal).toBeHidden();

  expect(errors).toEqual([]);
});
