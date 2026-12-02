import { test, expect, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import {
  createSyntheticHumanoidObjText,
  createSyntheticObjText,
  createSyntheticRiggedGlbBytes,
} from '../helpers/syntheticModels';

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

async function expectMinTouchTarget(page: Page, testId: string) {
  const el = page.getByTestId(testId);
  await expect(el, `${testId} visible`).toBeVisible();
  const box = (await el.boundingBox())!;
  expect(box, `${testId} boundingBox`).not.toBeNull();
  expect(box.width, `${testId} width >= 44`).toBeGreaterThanOrEqual(44);
  expect(box.height, `${testId} height >= 44`).toBeGreaterThanOrEqual(44);
}

async function expectNoHorizontalOverflow(page: Page, testId: string) {
  const overflow = await page.getByTestId(testId).evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(overflow.scrollWidth, `${testId} horizontal overflow`).toBeLessThanOrEqual(
    overflow.clientWidth + 1,
  );
}

test('1. Rigged VRM 1.0 & Mixamo GLB auto-import, posing, Look, ZIP export & reload persistence', async ({
  page,
}) => {
  const errors = await boot(page);

  // Import VRM 1.0 GLB -> smart auto-detect adds directly as posable CharacterObject without modal
  const vrmBytes = Array.from(createSyntheticRiggedGlbBytes({ style: 'vrm1' }));
  const vrmRes = await page.evaluate(
    (bytes) => window.__ripple!.importModelBytes('hero.vrm', bytes),
    vrmBytes,
  );
  expect(vrmRes.ok).toBe(true);
  expect(vrmRes.analysis?.detection).toBe('rigged-humanoid');
  await expect(page.getByTestId('import-dialog')).toBeHidden();

  const vrmCharId = await page.evaluate(() => {
    const doc = window.__ripple!.getDoc();
    return (
      Object.values(doc.objects).find(
        (o) => o.kind === 'character' && o.customAsset?.rigSource === 'vrm1',
      )?.id ?? null
    );
  });
  expect(vrmCharId).toBeTruthy();

  // Wait for CustomCharacter rig to register
  await page.waitForFunction(
    (id) => !!window.__ripple?.jointScreenPoint(id!, 'hips'),
    vrmCharId,
  );

  // Also verify Mixamo GLB auto-import detects as 'mixamo' without modal
  const mixamoBytes = Array.from(createSyntheticRiggedGlbBytes({ style: 'mixamo' }));
  const mixamoRes = await page.evaluate(
    (bytes) => window.__ripple!.importModelBytes('runner.glb', bytes),
    mixamoBytes,
  );
  expect(mixamoRes.ok).toBe(true);
  await expect(page.getByTestId('import-dialog')).toBeHidden();
  const mixamoCharId = await page.evaluate(() => {
    const doc = window.__ripple!.getDoc();
    return (
      Object.values(doc.objects).find(
        (o) => o.kind === 'character' && o.customAsset?.rigSource === 'mixamo',
      )?.id ?? null
    );
  });
  expect(mixamoCharId).toBeTruthy();
  await page.waitForFunction(
    (id) => !!window.__ripple?.jointScreenPoint(id!, 'hips'),
    mixamoCharId,
  );

  // Pose leftUpperArm on the VRM character & switch Look style 'toon' -> 'shaded'
  await page.evaluate((id) => {
    const r = window.__ripple!;
    r.rotateBone(id!, 'leftUpperArm', [0, 0, 0.38268, 0.92388]);
    r.setViewportStyle('toon');
    r.setViewportStyle('shaded');
    r.setCameraFrame({ preset: 'custom', widthPx: 320, heightPx: 240 });
  }, vrmCharId);
  await waitFrames(page, 2);

  // Fast 320x240 ZIP export verifying imported character produces a valid PNG layer
  const zipRes = await page.evaluate(() =>
    window.__ripple!.runExportData({
      mode: 'zip',
      format: 'png',
      scale: 1,
      transparent: true,
      isolation: 'occluded',
      passes: ['colour-id'],
      jpgQuality: 0.92,
    }),
  );
  expect(zipRes).not.toBeNull();
  const archive = unzipSync(new Uint8Array(zipRes!.bytes));
  const filenames = Object.keys(archive);
  expect(filenames).toContain('manifest.json');

  const manifest = JSON.parse(strFromU8(archive['manifest.json']!)) as {
    colourIdLegend?: Array<{ objectId: string; name: string; kind: string; hex: string }>;
  };
  expect(manifest.colourIdLegend?.some((e) => e.objectId === vrmCharId)).toBe(true);

  const pngFiles = filenames.filter((f) => f.endsWith('.png'));
  expect(pngFiles.length).toBeGreaterThanOrEqual(2);
  for (const name of pngFiles) {
    expect(Array.from(archive[name]!.slice(0, 4)), `${name} PNG magic`).toEqual([
      0x89, 0x50, 0x4e, 0x47,
    ]);
  }

  const savedAssetId = await page.evaluate(
    (id) => window.__ripple!.getCharacter(id!)?.customAsset?.assetId ?? null,
    vrmCharId,
  );
  expect(savedAssetId).toBeTruthy();

  // Flush autosave and reload -> verify imported character survives reload from IndexedDB
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForTimeout(150);
  await page.reload();
  await page.waitForFunction(
    (id) => !!window.__ripple?.jointScreenPoint(id!, 'hips'),
    vrmCharId,
  );

  const afterReload = await page.evaluate((id) => {
    const ch = window.__ripple!.getCharacter(id!);
    return ch
      ? {
          assetId: ch.customAsset?.assetId ?? null,
          rigSource: ch.customAsset?.rigSource ?? null,
          leftUpperArm: ch.pose.leftUpperArm,
        }
      : null;
  }, vrmCharId);
  expect(afterReload).not.toBeNull();
  expect(afterReload!.assetId).toBe(savedAssetId);
  expect(afterReload!.rigSource).toBe('vrm1');
  expect(afterReload!.leftUpperArm).toBeDefined();

  expect(errors).toEqual([]);
});

test('2. Static OBJ prop import, bone attachment & force-prop on rigged GLB', async ({ page }) => {
  const errors = await boot(page);

  const objBytes = Array.from(new TextEncoder().encode(createSyntheticObjText()));
  const objRes = await page.evaluate(
    (bytes) => window.__ripple!.importModelBytes('sword.obj', bytes),
    objBytes,
  );
  expect(objRes.ok).toBe(true);

  const dialog = page.getByTestId('import-dialog');
  await expect(dialog).toBeVisible();
  await settled(page);

  await expectNoHorizontalOverflow(page, 'import-dialog');
  await expectMinTouchTarget(page, 'import-autorig');
  await expectMinTouchTarget(page, 'import-as-prop');
  await expectMinTouchTarget(page, 'import-cancel');

  // Add as Prop
  await page.getByTestId('import-as-prop').click();
  await expect(dialog).toBeHidden();

  const propState = await page.evaluate(() => {
    const r = window.__ripple!;
    const activeId = r.getActiveObjectId();
    const obj = activeId ? r.getDoc().objects[activeId] : undefined;
    return obj && obj.kind === 'prop'
      ? {
          id: obj.id,
          prop: obj.prop,
          format: obj.customAsset?.format ?? null,
        }
      : null;
  });
  expect(propState).not.toBeNull();
  expect(propState!.prop).toBe('custom');
  expect(propState!.format).toBe('obj');

  // Attach custom prop to Character 1's rightHand
  const attached = await page.evaluate((propId) => {
    const r = window.__ripple!;
    const ok = r.attachProp(propId!, 'char-1', 'rightHand');
    const obj = r.getDoc().objects[propId!];
    return {
      ok,
      attachment:
        obj && obj.kind === 'prop' && obj.attachment
          ? { objectId: obj.attachment.objectId, bone: obj.attachment.bone }
          : null,
    };
  }, propState!.id);
  expect(attached.ok).toBe(true);
  expect(attached.attachment).toEqual({ objectId: 'char-1', bone: 'rightHand' });

  // Force-dialog on rigged Mixamo GLB -> confirm Add as Prop works cleanly
  const mixamoBytes = Array.from(createSyntheticRiggedGlbBytes({ style: 'mixamo' }));
  const forceRes = await page.evaluate(
    (bytes) => window.__ripple!.importModelBytes('mixamo.glb', bytes, true),
    mixamoBytes,
  );
  expect(forceRes.ok).toBe(true);
  await expect(dialog).toBeVisible();
  await settled(page);

  await expectMinTouchTarget(page, 'import-as-character');
  await expectMinTouchTarget(page, 'import-as-prop');

  await page.getByTestId('import-as-prop').click();
  await expect(dialog).toBeHidden();

  const forcedProp = await page.evaluate(() => {
    const r = window.__ripple!;
    const activeId = r.getActiveObjectId();
    const obj = activeId ? r.getDoc().objects[activeId] : undefined;
    return obj && obj.kind === 'prop'
      ? {
          id: obj.id,
          prop: obj.prop,
          format: obj.customAsset?.format ?? null,
        }
      : null;
  });
  expect(forcedProp).not.toBeNull();
  expect(forcedProp!.prop).toBe('custom');
  expect(forcedProp!.format).toBe('glb');

  expect(errors).toEqual([]);
});

test('3. Guided Auto-Rig wizard (~10 markers + Mirror L/R + Build Rig)', async ({ page }) => {
  const errors = await boot(page);

  const humanoidObjBytes = Array.from(new TextEncoder().encode(createSyntheticHumanoidObjText()));
  const res = await page.evaluate(
    (bytes) => window.__ripple!.importModelBytes('statue.obj', bytes),
    humanoidObjBytes,
  );
  expect(res.ok).toBe(true);

  const dialog = page.getByTestId('import-dialog');
  await expect(dialog).toBeVisible();
  await page.getByTestId('import-autorig').click();
  await expect(dialog).toBeHidden();

  const panel = page.getByTestId('autorig-panel');
  await expect(panel).toBeVisible();
  await settled(page);

  await expect(page.getByTestId('autorig-mirror')).toHaveAttribute('aria-pressed', 'true');
  for (const id of ['autorig-mirror', 'autorig-reset', 'autorig-cancel', 'autorig-build']) {
    await expectMinTouchTarget(page, id);
  }

  // Place leftElbow marker -> verify rightElbow automatically mirrors to [-0.28, 1.15, 0]
  await page.evaluate(() => {
    window.__ripple!.placeAutoRigMarker('leftElbow', [0.28, 1.15, 0]);
  });
  const mirrored = await page.evaluate(() => {
    const ui = window.__ripple!.getAutoRigState();
    return ui
      ? {
          leftElbow: ui.markers.leftElbow,
          rightElbow: ui.markers.rightElbow,
          rightPlaced: Boolean(ui.placed.rightElbow),
        }
      : null;
  });
  expect(mirrored).not.toBeNull();
  expect(mirrored!.leftElbow).toEqual([0.28, 1.15, 0]);
  expect(mirrored!.rightElbow).toEqual([-0.28, 1.15, 0]);
  expect(mirrored!.rightPlaced).toBe(true);

  // Build Rig
  await page.getByTestId('autorig-build').click();
  await expect(panel).toBeHidden();

  const builtChar = await page.evaluate(() => {
    const doc = window.__ripple!.getDoc();
    const ch = Object.values(doc.objects).find(
      (o) => o.kind === 'character' && o.customAsset?.rigSource === 'autorig',
    );
    return ch && ch.kind === 'character'
      ? {
          id: ch.id,
          rigSource: ch.customAsset?.rigSource ?? null,
          hasMarkers: Boolean(ch.customAsset?.autoRigMarkers),
          autoRigUi: window.__ripple!.getAutoRigState(),
        }
      : null;
  });
  expect(builtChar).not.toBeNull();
  expect(builtChar!.rigSource).toBe('autorig');
  expect(builtChar!.hasMarkers).toBe(true);
  expect(builtChar!.autoRigUi).toBeNull();

  // Wait for rig to register and verify posing works cleanly
  await page.waitForFunction(
    (id) => !!window.__ripple?.jointScreenPoint(id!, 'hips'),
    builtChar!.id,
  );
  await page.evaluate((id) => {
    window.__ripple!.rotateBone(id!, 'leftUpperArm', [0, 0, 0.2588, 0.9659]);
  }, builtChar!.id);

  const posedQuat = await page.evaluate(
    (id) => window.__ripple!.getCharacter(id!)?.pose.leftUpperArm ?? null,
    builtChar!.id,
  );
  expect(posedQuat).toEqual([0, 0, 0.2588, 0.9659]);

  expect(errors).toEqual([]);
});

test('4. Apple Pencil weight-painting brush, Mirror X, Undo/Redo & .rwgt reload persistence', async ({
  page,
}) => {
  const errors = await boot(page);

  // Create an auto-rigged character and wait for its rig to mount
  const humanoidObjBytes = Array.from(new TextEncoder().encode(createSyntheticHumanoidObjText()));
  const charId = await page.evaluate(async (bytes) => {
    const r = window.__ripple!;
    await r.importModelBytes('paint-human.obj', bytes);
    await r.startAutoRigFromDraft();
    return await r.finishAutoRig();
  }, humanoidObjBytes);
  expect(charId).toBeTruthy();

  await page.waitForFunction(
    (id) => !!window.__ripple?.jointScreenPoint(id!, 'hips'),
    charId,
  );
  await waitFrames(page, 2);

  // Enter weight-paint mode
  const entered = await page.evaluate((id) => window.__ripple!.enterWeightPaint(id!), charId);
  expect(entered).toBe(true);

  const wpBar = page.getByTestId('weight-paint-bar');
  await expect(wpBar).toBeVisible();
  await settled(page);

  await expectNoHorizontalOverflow(page, 'weight-paint-bar');
  for (const id of [
    'wp-bone-select',
    'wp-mode-add',
    'wp-mode-subtract',
    'wp-mode-smooth',
    'wp-mirror',
    'wp-finger-paint',
    'wp-undo',
    'wp-redo',
    'wp-cancel',
    'wp-done',
  ]) {
    await expectMinTouchTarget(page, id);
  }

  // Apply Apple Pencil test stroke with Mirror X
  const strokeRes = await page.evaluate(() =>
    window.__ripple!.applyWeightTestStroke({
      bone: 'leftUpperArm',
      mode: 'add',
      mirrorX: true,
      hitLocal: [0.22, 1.32, 0],
      pressure: 0.85,
      pointerType: 'pen',
    }),
  );
  expect(strokeRes).not.toBeNull();
  expect(strokeRes!.changedVertices).toBeGreaterThan(0);

  const afterStroke = await page.evaluate(() => window.__ripple!.getWeightPaintState());
  expect(afterStroke?.canUndo).toBe(true);

  // Undo & Redo
  await page.getByTestId('wp-undo').click();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getWeightPaintState()?.canRedo ?? false))
    .toBe(true);

  await page.getByTestId('wp-redo').click();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getWeightPaintState()?.canUndo ?? false))
    .toBe(true);

  // Commit weights -> .rwgt saved to IndexedDB and weightsAssetId stored on character
  await page.getByTestId('wp-done').click();
  await expect(wpBar).toBeHidden();

  const weightsAssetId = await page.evaluate(
    (id) => window.__ripple!.getCharacter(id!)?.customAsset?.weightsAssetId ?? null,
    charId,
  );
  expect(weightsAssetId).toBeTruthy();
  expect(weightsAssetId!.startsWith('wgt-')).toBe(true);

  // Flush autosave and reload -> verify weightsAssetId survives reload
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForTimeout(150);
  await page.reload();
  await page.waitForFunction(
    (id) => !!window.__ripple?.jointScreenPoint(id!, 'hips'),
    charId,
  );

  const persistedWeightsId = await page.evaluate(
    (id) => window.__ripple!.getCharacter(id!)?.customAsset?.weightsAssetId ?? null,
    charId,
  );
  expect(persistedWeightsId).toBe(weightsAssetId);

  expect(errors).toEqual([]);
});

test('5. .ripplepose full asset & .rwgt round-trip across clean IndexedDB', async ({ page }) => {
  const errors = await boot(page);

  const propBytes = Array.from(new TextEncoder().encode(createSyntheticObjText()));
  const humanoidBytes = Array.from(new TextEncoder().encode(createSyntheticHumanoidObjText()));

  // Build scene with custom prop + auto-rigged character with painted weights
  const propId = await page.evaluate(async (bytes) => {
    const r = window.__ripple!;
    await r.importModelBytes('sword.obj', bytes);
    return await r.confirmImportAsProp();
  }, propBytes);
  expect(propId).toBeTruthy();

  const charId = await page.evaluate(async (bytes) => {
    const r = window.__ripple!;
    await r.importModelBytes('hero-autorig.obj', bytes);
    await r.startAutoRigFromDraft();
    return await r.finishAutoRig();
  }, humanoidBytes);
  expect(charId).toBeTruthy();

  await page.waitForFunction(
    (id) => !!window.__ripple?.jointScreenPoint(id!, 'hips'),
    charId,
  );
  await waitFrames(page, 2);

  const weightsAssetId = await page.evaluate(async (id) => {
    const r = window.__ripple!;
    r.enterWeightPaint(id!);
    r.applyWeightTestStroke({
      bone: 'leftUpperArm',
      mode: 'add',
      mirrorX: true,
      hitLocal: [0.22, 1.32, 0],
      pressure: 0.85,
      pointerType: 'pen',
    });
    await r.commitWeightPaint();
    return r.getCharacter(id!)?.customAsset?.weightsAssetId ?? null;
  }, charId);
  expect(weightsAssetId).toBeTruthy();

  const charModelAssetId = await page.evaluate(
    (id) => window.__ripple!.getCharacter(id!)?.customAsset?.assetId ?? null,
    charId,
  );
  const propModelAssetId = await page.evaluate((id) => {
    const obj = window.__ripple!.getDoc().objects[id!];
    return obj && obj.kind === 'prop' ? obj.customAsset?.assetId ?? null : null;
  }, propId);
  expect(charModelAssetId).toBeTruthy();
  expect(propModelAssetId).toBeTruthy();

  // Export .ripplepose and verify assets/<modelAssetId>.obj + assets/<weightsAssetId>.rwgt inside ZIP
  const exported = await page.evaluate(() => window.__ripple!.exportProjectFileBytes());
  expect(exported).not.toBeNull();
  const archive = unzipSync(new Uint8Array(exported!.bytes));
  const archiveKeys = Object.keys(archive);
  expect(archiveKeys).toContain(`assets/${propModelAssetId}.obj`);
  expect(archiveKeys).toContain(`assets/${charModelAssetId}.obj`);
  expect(archiveKeys).toContain(`assets/${weightsAssetId}.rwgt`);

  // Clear IndexedDB assets and create a fresh blank scene
  await page.evaluate(async () => {
    const r = window.__ripple!;
    await r.clearAllIndexedDbAssets();
    await r.createProject('Clean Slate');
  });
  const afterClearCount = await page.evaluate(
    async () => (await window.__ripple!.listStoredAssets()).length,
  );
  expect(afterClearCount).toBe(0);

  // Import .ripplepose bytes -> verify model assets + .rwgt restored in IndexedDB & scene objects back
  const imported = await page.evaluate(
    (bytes) => window.__ripple!.importProjectFileBytes(bytes),
    exported!.bytes,
  );
  expect(imported.ok).toBe(true);

  const restored = await page.evaluate(
    async ({ cId, pId, wId }) => {
      const r = window.__ripple!;
      const assets = await r.listStoredAssets();
      const doc = r.getDoc();
      const ch = r.getCharacter(cId!);
      const pr = doc.objects[pId!];
      return {
        assetIds: assets.map((a) => a.assetId),
        charWeightsId: ch?.customAsset?.weightsAssetId ?? null,
        propCustom: pr && pr.kind === 'prop' ? pr.prop === 'custom' : false,
        expectedWeightsId: wId,
      };
    },
    { cId: charId, pId: propId, wId: weightsAssetId },
  );

  expect(restored.assetIds).toContain(propModelAssetId);
  expect(restored.assetIds).toContain(charModelAssetId);
  expect(restored.assetIds).toContain(weightsAssetId);
  expect(restored.charWeightsId).toBe(weightsAssetId);
  expect(restored.propCustom).toBe(true);

  expect(errors).toEqual([]);
});

test('6. UI touch targets (>=44x44px) & Scene -> Import tab layout', async ({ page }) => {
  const errors = await boot(page);

  await expectMinTouchTarget(page, 'btn-import-rail');

  const sceneTab = page.getByTestId('tab-scene');
  if (!(await sceneTab.isVisible())) {
    await page.getByRole('button', { name: 'Body', exact: true }).click();
    await expect(sceneTab).toBeVisible();
  }
  await sceneTab.scrollIntoViewIfNeeded();
  await sceneTab.click();
  await expect(sceneTab).toHaveAttribute('aria-selected', 'true');
  await settled(page);

  const subTabs = ['add-tab-figures', 'add-tab-props', 'add-tab-animals', 'scene-tab-import'];
  for (const id of subTabs) {
    await expectMinTouchTarget(page, id);
  }

  await page.getByTestId('scene-tab-import').click();
  await expectMinTouchTarget(page, 'btn-import-model');

  const panelOverflow = await page.getByTestId('scene-tab-import').evaluate((el) => {
    const container = el.closest('.panel-scroll, .sheet-body, .inspector') ?? el.parentElement!;
    return {
      scrollWidth: container.scrollWidth,
      clientWidth: container.clientWidth,
    };
  });
  expect(panelOverflow.scrollWidth).toBeLessThanOrEqual(panelOverflow.clientWidth + 1);

  expect(errors).toEqual([]);
});
