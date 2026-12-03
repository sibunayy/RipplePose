import { test, expect, type Page } from '@playwright/test';
import {
  closeDrawerIfPortrait,
  openInspector,
  openSceneAdd,
  openSceneSubTab,
  openStudio,
  openStyleSubTab,
  openTab,
  settled,
} from './helpers/ui';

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
  page.on('requestfailed', (req) =>
    failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText ?? 'failed'})`),
  );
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

test('1. Unwarped draped clothing & anti-clip morph riding across outfits, body morphs, and crouch pose', async ({
  page,
}) => {
  const { errors, glbs, failedRequests } = await boot(page);

  // Open Selected -> Style -> Clothes and apply Tee + Pants.
  await openStyleSubTab(page, 'clothes');
  await page.getByTestId('clothing-top-tee').click();
  await page.getByTestId('clothing-bottom-pants').click();

  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.clothing))
    .toMatchObject({ top: 'tee', bottom: 'pants' });
  await expect.poll(() => glbs.some((g) => g.url.includes('/clothing/tee.glb') && g.status === 200)).toBe(true);
  await expect.poll(() => glbs.some((g) => g.url.includes('/clothing/pants.glb') && g.status === 200)).toBe(true);

  // Also test Jacket + Skirt draped GLBs load cleanly.
  await page.getByTestId('clothing-top-jacket').click();
  await page.getByTestId('clothing-bottom-skirt').click();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.clothing))
    .toMatchObject({ top: 'jacket', bottom: 'skirt' });
  await expect.poll(() => glbs.some((g) => g.url.includes('/clothing/jacket.glb') && g.status === 200)).toBe(true);
  await expect.poll(() => glbs.some((g) => g.url.includes('/clothing/skirt.glb') && g.status === 200)).toBe(true);

  // Switch back to Tee + Pants and stress-test morph riding with Breast, Gut, Weight, and Muscle.
  await page.getByTestId('clothing-top-tee').click();
  await page.getByTestId('clothing-bottom-pants').click();

  await openTab(page, 'body');
  const breast = page.getByTestId('slider-body-breast');
  await breast.scrollIntoViewIfNeeded();
  await breast.fill('0.9');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body.breast)).toBeCloseTo(0.9, 2);

  const gut = page.getByTestId('slider-body-gut');
  await gut.scrollIntoViewIfNeeded();
  await gut.fill('0.85');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body.gut)).toBeCloseTo(0.85, 2);

  const weight = page.getByRole('slider', { name: 'Weight' });
  await weight.scrollIntoViewIfNeeded();
  await weight.fill('0.7');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body.weight)).toBeCloseTo(0.7, 2);

  const muscle = page.getByRole('slider', { name: 'Muscle' });
  await muscle.scrollIntoViewIfNeeded();
  await muscle.fill('0.75');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.body.muscle)).toBeCloseTo(0.75, 2);

  // Apply an action crouch pose from Pose -> Library.
  await openTab(page, 'library');
  await page.getByRole('group', { name: 'Pose categories' }).getByRole('button', { name: 'Action', exact: true }).click();
  const crouchCard = page.getByTestId('pose-card-action-hero-landing-crouch');
  await crouchCard.scrollIntoViewIfNeeded();
  await crouchCard.click();

  await closeDrawerIfPortrait(page);
  await waitFrames(page, 4);

  // Verify zero NaN joints, non-blank 3D render, and all clothing/hair GLBs loaded HTTP 200.
  const sanity = await page.evaluate(() => {
    const bones = ['hips', 'chest', 'head', 'leftHand', 'rightHand', 'leftFoot', 'rightFoot'] as const;
    const pts = bones.map((b) => window.__ripple!.jointScreenPoint('char-1', b));
    const allFinite = pts.every((p) => p !== null && Number.isFinite(p.x) && Number.isFinite(p.y));
    const painted = window.__ripple!.countPaintedPixels();
    return { allFinite, painted };
  });
  expect(sanity.allFinite).toBe(true);
  expect(sanity.painted).toBeGreaterThan(500);

  expect(glbs.some((g) => g.url.includes('/hair/') && g.status === 200)).toBe(true);
  expect(glbs.filter((g) => g.status !== 200)).toEqual([]);
  expect(failedRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('2. Context-first inspector adapts cleanly for Figure, Prop, and Animal with zero dead controls', async ({
  page,
}) => {
  const { errors, failedRequests } = await boot(page);

  await openInspector(page);

  // Default Figure selected: top tab says "Figure" and shows Pose | Shape | Style | Move.
  const selectedTab = page.getByTestId('tab-selected');
  await expect(selectedTab).toHaveAttribute('aria-selected', 'true');
  await expect(selectedTab).toContainText('Figure');
  await expect(page.getByTestId('tab-pose')).toBeVisible();
  await expect(page.getByTestId('tab-body')).toBeVisible();
  await expect(page.getByTestId('tab-style')).toBeVisible();
  await expect(page.getByTestId('tab-move')).toBeVisible();

  // Selecting leftUpperArm shows clean human English "Left Upper Arm" (not raw camelCase leftUpperArm).
  await page.evaluate(() => window.__ripple!.select({ objectId: 'char-1', bone: 'leftUpperArm' }));
  await openTab(page, 'pose');
  const jointBadge = page.getByTestId('selected-joint-label');
  await jointBadge.scrollIntoViewIfNeeded();
  await expect(jointBadge).toHaveText('Left Upper Arm');
  expect(await jointBadge.innerText()).not.toContain('leftUpperArm');

  // Add & select a Prop via Scene -> Add -> Props: inspector auto-switches to Selected ("Prop").
  await openSceneAdd(page, 'props');
  const addSword = page.getByTestId('add-prop-sword');
  await addSword.scrollIntoViewIfNeeded();
  await addSword.click();
  await settled(page);

  await expect(selectedTab).toHaveAttribute('aria-selected', 'true');
  await expect(selectedTab).toContainText('Prop');
  await expect(page.getByTestId('prop-attach-btn')).toBeVisible();
  await expect(page.getByTestId('prop-snap-right-btn')).toBeVisible();
  await expect(page.getByTestId('prop-snap-left-btn')).toBeVisible();
  for (let i = 0; i < 5; i += 1) {
    await expect(page.getByTestId(`prop-shade-${i}`)).toBeVisible();
  }
  await expect(page.getByTestId('transform-card')).toBeVisible();

  // Zero human Pose / Hands / Body / Style controls when a Prop is selected.
  await expect(page.getByTestId('tab-pose')).toHaveCount(0);
  await expect(page.getByTestId('tab-body')).toHaveCount(0);
  await expect(page.getByTestId('tab-style')).toHaveCount(0);
  await expect(page.getByTestId('tab-hands')).toHaveCount(0);
  await expect(page.getByTestId('tab-library')).toHaveCount(0);

  // Add & select an Animal via Scene -> Add -> Animals: inspector auto-switches to Selected ("Animal").
  await openSceneAdd(page, 'animals');
  const addCat = page.getByTestId('add-animal-cat');
  await addCat.scrollIntoViewIfNeeded();
  await addCat.click();
  await settled(page);

  await expect(selectedTab).toHaveAttribute('aria-selected', 'true');
  await expect(selectedTab).toContainText('Animal');
  await expect(page.getByTestId('tab-pose')).toBeVisible();
  await expect(page.getByTestId('tab-move')).toBeVisible();

  // Zero human Library / Hands / Body / Style controls when an Animal is selected.
  await expect(page.getByTestId('tab-body')).toHaveCount(0);
  await expect(page.getByTestId('tab-style')).toHaveCount(0);
  await expect(page.getByTestId('tab-hands')).toHaveCount(0);
  await expect(page.getByTestId('tab-library')).toHaveCount(0);

  expect(failedRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('3. United settings jumps, preserved collapsible Section state, and ToolRail import accept extensions', async ({
  page,
}) => {
  const { errors, failedRequests } = await boot(page);

  // HDRI Sky + Backdrops live together in Scene -> Stage; jumping from Studio -> Light lands straight there.
  await openStudio(page, 'light', 'presets');
  await expect(page.getByTestId('section-light-sky')).toHaveCount(0);
  const jumpStage = page.getByTestId('jump-scene-stage');
  await jumpStage.scrollIntoViewIfNeeded();
  await jumpStage.click();
  await settled(page);

  await expect(page.getByTestId('tab-scene')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('scene-tab-stage')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('section-backdrops')).toBeVisible();
  await expect(page.getByTestId('section-light-sky')).toBeVisible();

  // DOF lives solely in Studio -> Camera -> Focus; Look -> FX has zero toggle-dof and jumps straight there.
  await openStudio(page, 'look', 'fx');
  await expect(page.getByTestId('toggle-dof')).toHaveCount(0);
  const jumpDof = page.getByTestId('jump-camera-focus');
  await jumpDof.scrollIntoViewIfNeeded();
  await jumpDof.click();
  await settled(page);

  await expect(page.getByTestId('tab-studio')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('tab-camera')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('camera-subtab-focus')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('section-camera-dof')).toBeVisible();
  await expect(page.getByTestId('toggle-dof')).toBeVisible();

  // Toggle a collapsible Section closed, switch to Scene and back -> confirm section stays closed.
  await openTab(page, 'pose');
  const rigSection = page.getByTestId('section-rig-options');
  const rigToggle = rigSection.locator('.rp-section__toggle').first();
  await rigToggle.scrollIntoViewIfNeeded();
  await expect(rigToggle).toHaveAttribute('aria-expanded', 'true');
  await rigToggle.click();
  await expect(rigToggle).toHaveAttribute('aria-expanded', 'false');

  await openSceneSubTab(page, 'layers');
  await openTab(page, 'pose');

  const rigToggleAfter = page.getByTestId('section-rig-options').locator('.rp-section__toggle').first();
  await expect(rigToggleAfter).toHaveAttribute('aria-expanded', 'false');
  const persistedClosed = await page.evaluate(() => window.__ripple!.getTabState().openSections['section-rig-options']);
  expect(persistedClosed).toBe(false);

  // Verify ToolRail's import <input type="file"> accepts .dae and .zip (plus standard 3D formats).
  const acceptAttr = await page.locator('[data-testid="tool-rail"] input[type="file"]').getAttribute('accept');
  expect(acceptAttr).toBeTruthy();
  expect(acceptAttr).toContain('.dae');
  expect(acceptAttr).toContain('.zip');

  expect(failedRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('4. Apple Studio Warm Minimal aesthetic, dark stage in Light mode, >=44px targets & responsive stress matrix', async ({
  page,
}) => {
  test.slow();
  const { errors, failedRequests } = await boot(page, { width: 1280, height: 800 });

  // Verify warm terracotta accent token in Dark mode.
  await page.evaluate(() => window.__ripple!.setTheme('dark'));
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme')))
    .toBe('dark');
  const darkTokens = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    return {
      accent: cs.getPropertyValue('--accent').trim().toLowerCase(),
      stageBg: cs.getPropertyValue('--stage-bg').trim().toLowerCase(),
    };
  });
  expect(darkTokens.accent).toBe('#e06d3b');
  expect(darkTokens.stageBg).toBe('#1e1f23');

  // Switch to Light mode and verify warm burnt terracotta accent + dark 3D stage stays dark.
  await page.evaluate(() => window.__ripple!.setTheme('light'));
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme')))
    .toBe('light');

  const lightTokens = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    return {
      accent: cs.getPropertyValue('--accent').trim().toLowerCase(),
      stageBg: cs.getPropertyValue('--stage-bg').trim().toLowerCase(),
      bg: cs.getPropertyValue('--bg').trim().toLowerCase(),
    };
  });
  expect(lightTokens.accent).toBe('#b94a1c');
  expect(lightTokens.stageBg).toBe('#1e1f23');
  expect(lightTokens.bg).toBe('#f4f3ef');

  await waitFrames(page, 2);
  const stageUrl = await page.evaluate(() => window.__ripple!.capturePngDataUrl());
  expect(stageUrl).toMatch(/^data:image\/png/);
  const stageLum = await page.evaluate(async (url) => {
    const img = new Image();
    img.src = url!;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 96;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 96, 96);
    const px = ctx.getImageData(0, 0, 96, 96).data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) {
      sum += 0.2126 * px[i]! + 0.7152 * px[i + 1]! + 0.0722 * px[i + 2]!;
    }
    return sum / (96 * 96);
  }, stageUrl);
  expect(stageLum).toBeLessThan(110);

  // Restore dark mode for responsive stress checks.
  await page.evaluate(() => window.__ripple!.setTheme('dark'));

  // Responsive stress matrix: Desktop, iPad Portrait, iPad Pro 12.9", iPad Split View, and iPhone.
  const viewports = [
    { label: 'Desktop', width: 1280, height: 800 },
    { label: 'iPad Portrait', width: 820, height: 1180 },
    { label: 'iPad Pro 12.9"', width: 1024, height: 1366 },
    { label: 'iPad Split View', width: 420, height: 1180 },
    { label: 'iPhone', width: 375, height: 667 },
  ] as const;

  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await openInspector(page);
    await settled(page);

    // Check top 3 tabs >= 44x44px and zero overflow.
    for (const id of ['tab-selected', 'tab-scene', 'tab-studio'] as const) {
      const box = (await page.getByTestId(id).boundingBox())!;
      expect(box.width, `${vp.label} ${id} width >= 44`).toBeGreaterThanOrEqual(44);
      expect(box.height, `${vp.label} ${id} height >= 44`).toBeGreaterThanOrEqual(44);
    }

    // Check Figure sub-pills >= 44x44px and zero overflow.
    await openTab(page, 'selected');
    for (const id of ['tab-pose', 'tab-body', 'tab-style', 'tab-move'] as const) {
      const box = (await page.getByTestId(id).boundingBox())!;
      expect(box.width, `${vp.label} ${id} width >= 44`).toBeGreaterThanOrEqual(44);
      expect(box.height, `${vp.label} ${id} height >= 44`).toBeGreaterThanOrEqual(44);
    }

    // Check Scene sub-pills >= 44x44px and zero overflow.
    await openTab(page, 'scene');
    for (const id of ['scene-tab-layers', 'scene-tab-add', 'scene-tab-stage'] as const) {
      const box = (await page.getByTestId(id).boundingBox())!;
      expect(box.width, `${vp.label} ${id} width >= 44`).toBeGreaterThanOrEqual(44);
      expect(box.height, `${vp.label} ${id} height >= 44`).toBeGreaterThanOrEqual(44);
    }

    // Check Studio sub-pills >= 44x44px and zero overflow.
    await openTab(page, 'studio');
    for (const id of ['tab-light', 'tab-camera', 'tab-look'] as const) {
      const box = (await page.getByTestId(id).boundingBox())!;
      expect(box.width, `${vp.label} ${id} width >= 44`).toBeGreaterThanOrEqual(44);
      expect(box.height, `${vp.label} ${id} height >= 44`).toBeGreaterThanOrEqual(44);
    }

    const overflow = await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('.panel-scroll');
      return {
        docOverflow: document.documentElement.scrollWidth - window.innerWidth,
        panelOverflow: scroller ? scroller.scrollWidth - scroller.clientWidth : 0,
      };
    });
    expect(overflow.docOverflow, `${vp.label} document overflow`).toBeLessThanOrEqual(0);
    expect(overflow.panelOverflow, `${vp.label} panel-scroll overflow`).toBeLessThanOrEqual(1);
  }

  expect(failedRequests).toEqual([]);
  expect(errors).toEqual([]);
});
