import { test, expect, type Page } from '@playwright/test';

test.describe.configure({ timeout: 60_000 });

async function boot(page: Page, url = './?e2e') {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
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

async function openStudioCamera(page: Page) {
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
  const camSubtab = page.getByTestId('studio-subtab-camera');
  await expect(camSubtab).toBeVisible();
  if ((await camSubtab.getAttribute('aria-selected')) !== 'true') {
    await camSubtab.click();
  }
  await expect(page.getByTestId('camera-panel')).toBeVisible();
  await settled(page);
}

test('Settings modal: Graphics Quality, Switch Quality shortcut & >=44px touch targets', async ({ page }) => {
  const errors = await boot(page);

  const settingsBtn = page.getByTestId('btn-settings');
  await expect(settingsBtn).toBeVisible();
  const btnBox = (await settingsBtn.boundingBox())!;
  expect(btnBox.width).toBeGreaterThanOrEqual(44);
  expect(btnBox.height).toBeGreaterThanOrEqual(44);

  await settingsBtn.click();
  const modal = page.getByTestId('settings-modal');
  await expect(modal).toBeVisible();
  await settled(page);

  // Zero horizontal overflow inside settings modal
  const modalOverflow = await modal.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(modalOverflow.scrollWidth).toBeLessThanOrEqual(modalOverflow.clientWidth + 1);

  // Touch target >= 44x44px check for key Settings controls
  for (const id of [
    'btn-settings',
    'settings-modal-close',
    'quality-opt-auto',
    'quality-opt-low',
    'quality-opt-high',
    'theme-opt-system',
    'theme-opt-dark',
    'theme-opt-light',
  ]) {
    const loc = page.getByTestId(id);
    await loc.scrollIntoViewIfNeeded();
    const box = (await loc.boundingBox())!;
    expect(box.width, `${id} width >= 44`).toBeGreaterThanOrEqual(44);
    expect(box.height, `${id} height >= 44`).toBeGreaterThanOrEqual(44);
  }

  // Select Low quality
  const lowOpt = page.getByTestId('quality-opt-low');
  await lowOpt.scrollIntoViewIfNeeded();
  await lowOpt.click();
  await expect(lowOpt).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => page.evaluate(() => window.__ripple!.getQuality())).toBe('low');

  // Close Settings, open Studio -> Camera, verify Switch Quality... shortcut appears and opens Settings
  await page.getByTestId('settings-modal-close').click();
  await expect(modal).toHaveCount(0);

  await openStudioCamera(page);
  const switchBtn = page.getByTestId('btn-switch-quality').first();
  await switchBtn.scrollIntoViewIfNeeded();
  await expect(switchBtn).toBeVisible();
  await switchBtn.click();
  await expect(modal).toBeVisible();

  // Restore Auto quality
  const autoOpt = page.getByTestId('quality-opt-auto');
  await autoOpt.scrollIntoViewIfNeeded();
  await autoOpt.click();
  await expect(autoOpt).toHaveAttribute('aria-checked', 'true');

  await page.getByTestId('settings-modal-close').click();
  await expect(modal).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('Appearance: System / Dark / Light, reload persistence & 3D stage stays dark in Light mode', async ({ page }) => {
  const errors = await boot(page);

  await page.getByTestId('btn-settings').click();
  const modal = page.getByTestId('settings-modal');
  await expect(modal).toBeVisible();

  // Switch to Light theme
  const lightOpt = page.getByTestId('theme-opt-light');
  await lightOpt.scrollIntoViewIfNeeded();
  await lightOpt.click();

  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme')))
    .toBe('light');
  const lightThemeState = await page.evaluate(() => window.__ripple!.getTheme());
  expect(lightThemeState.preference).toBe('light');
  expect(lightThemeState.resolved).toBe('light');

  // Verify light UI chrome panel has light background and dark readable text
  const chromeContrast = await modal.evaluate((el) => {
    const s = window.getComputedStyle(el);
    const parseRgb = (css: string) => {
      const m = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
    };
    const lum = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return {
      bgLum: lum(parseRgb(s.backgroundColor)),
      fgLum: lum(parseRgb(s.color)),
    };
  });
  expect(chromeContrast.bgLum).toBeGreaterThan(180);
  expect(chromeContrast.fgLum).toBeLessThan(80);

  // Close modal so canvas is unobstructed and verify 3D stage stays dark
  await page.getByTestId('settings-modal-close').click();
  await expect(modal).toHaveCount(0);
  await waitFrames(page, 2);

  const canvasBox = (await page.locator('[data-testid="viewport"] canvas').boundingBox())!;
  const png = await page.screenshot({
    type: 'png',
    clip: { x: canvasBox.x, y: canvasBox.y, width: canvasBox.width, height: canvasBox.height },
    animations: 'disabled',
  });
  const canvasLum = await page.evaluate(async (dataUrl) => {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const w = Math.max(1, Math.min(img.width, 128));
    const h = Math.max(1, Math.min(img.height, 128));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    let sum = 0;
    const n = w * h;
    for (let i = 0; i < data.length; i += 4) {
      sum += 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!;
    }
    return sum / n;
  }, `data:image/png;base64,${png.toString('base64')}`);
  expect(canvasLum).toBeLessThan(100);

  // Reload page and verify Light theme persists from localStorage
  await page.reload();
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme')))
    .toBe('light');

  // Switch to Dark, then back to System
  await page.getByTestId('btn-settings').click();
  await expect(modal).toBeVisible();

  const darkOpt = page.getByTestId('theme-opt-dark');
  await darkOpt.scrollIntoViewIfNeeded();
  await darkOpt.click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme')))
    .toBe('dark');

  const systemOpt = page.getByTestId('theme-opt-system');
  await systemOpt.scrollIntoViewIfNeeded();
  await systemOpt.click();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getTheme().preference))
    .toBe('system');

  await page.getByTestId('settings-modal-close').click();
  expect(errors).toEqual([]);
});

test('Welcome Tips 3-step tour, Replay Welcome Tips, & Gestures/Shortcuts Help modal', async ({ page, isMobile }) => {
  const errors = await boot(page);

  // Replay Welcome Tips from Settings
  await page.getByTestId('btn-settings').click();
  await expect(page.getByTestId('settings-modal')).toBeVisible();
  const replayBtn = page.getByTestId('btn-replay-welcome');
  await replayBtn.scrollIntoViewIfNeeded();
  await replayBtn.click();

  const welcome = page.getByTestId('welcome-modal');
  await expect(welcome).toBeVisible();
  await expect(welcome.locator('.rp-welcome-dots')).toHaveAttribute('aria-label', 'Step 1 of 3');

  // Step 1 -> Step 2 -> Step 1 -> Step 2 -> Step 3 -> Done
  await page.getByTestId('welcome-next').click();
  await expect(welcome.locator('.rp-welcome-dots')).toHaveAttribute('aria-label', 'Step 2 of 3');
  await page.getByTestId('welcome-back').click();
  await expect(welcome.locator('.rp-welcome-dots')).toHaveAttribute('aria-label', 'Step 1 of 3');
  await page.getByTestId('welcome-next').click();
  await page.getByTestId('welcome-next').click();
  await expect(welcome.locator('.rp-welcome-dots')).toHaveAttribute('aria-label', 'Step 3 of 3');

  await page.getByTestId('welcome-done').click();
  await expect(welcome).toHaveCount(0);

  const seenFlag = await page.evaluate(() => localStorage.getItem('ripplepose:onboarding-seen:v1'));
  expect(seenFlag).toBe('1');

  // Close Settings if still open underneath
  const settingsClose = page.getByTestId('settings-modal-close');
  if (await settingsClose.isVisible()) {
    await settingsClose.click();
  }

  // Reload page -> Welcome modal must NOT reopen
  await page.reload();
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  await expect(page.getByTestId('welcome-modal')).toHaveCount(0);

  // Open Help modal via `?` on desktop or Settings -> Gestures & Shortcuts on touch
  if (!isMobile) {
    await page.keyboard.press('?');
  } else {
    await page.getByTestId('btn-settings').click();
    const openHelpBtn = page.getByTestId('btn-open-help');
    await openHelpBtn.scrollIntoViewIfNeeded();
    await openHelpBtn.click();
  }

  const helpModal = page.getByTestId('help-modal');
  await expect(helpModal).toBeVisible();
  await settled(page);

  const touchTab = page.getByTestId('help-tab-touch');
  const keyboardTab = page.getByTestId('help-tab-keyboard');
  await expect(touchTab).toHaveAttribute('aria-selected', 'true');
  const touchOverflow = await helpModal.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(touchOverflow.scrollWidth).toBeLessThanOrEqual(touchOverflow.clientWidth + 1);

  await keyboardTab.click();
  await expect(keyboardTab).toHaveAttribute('aria-selected', 'true');
  await expect(helpModal.locator('#help-panel-keyboard')).toBeVisible();
  const kbdOverflow = await helpModal.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(kbdOverflow.scrollWidth).toBeLessThanOrEqual(kbdOverflow.clientWidth + 1);

  await page.getByTestId('help-modal-close').click();
  await expect(helpModal).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('Accessibility: modal focus trap, Escape focus restoration, aria-live region & reduced motion', async ({
  page,
}) => {
  const errors = await boot(page);

  const settingsBtn = page.getByTestId('btn-settings');
  await settingsBtn.focus();
  await settingsBtn.click();

  const modal = page.getByTestId('settings-modal');
  await expect(modal).toBeVisible();

  // Initial focus is inside the modal
  const initialInside = await page.evaluate(() => {
    const m = document.querySelector('[data-testid="settings-modal"]');
    return Boolean(m && document.activeElement && m.contains(document.activeElement));
  });
  expect(initialInside).toBe(true);

  // Tabbing 25 times never escapes the modal
  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => {
      const m = document.querySelector('[data-testid="settings-modal"]');
      return Boolean(m && document.activeElement && m.contains(document.activeElement));
    });
    expect(inside, `Tab step ${i + 1} stayed inside settings-modal`).toBe(true);
  }

  // Escape closes modal and restores focus to btn-settings
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await expect(settingsBtn).toBeFocused();

  // Persistent aria-live="polite" toast region exists in the DOM
  await expect(page.locator('.toast-region[aria-live="polite"]')).toHaveCount(1);

  // Reduced motion: camera Frame All updates immediately with zero errors
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => window.__ripple!.setObjectTransform('char-1', { position: [2, 0, 0] }));
  const beforeCam = await page.evaluate(() => window.__ripple!.getCameraState());
  const framed = await page.evaluate(() => window.__ripple!.frameAll());
  expect(framed).toBe(true);
  const afterCam = await page.evaluate(() => window.__ripple!.getCameraState());
  expect(afterCam).not.toEqual(beforeCam);

  expect(errors).toEqual([]);
});

test('Responsive stress matrix: iPhone Portrait (375x667) & iPad Split View (420x1180, 507x1180)', async ({
  page,
}) => {
  const errors = await boot(page);

  const viewports = [
    { width: 375, height: 667 },
    { width: 420, height: 1180 },
    { width: 507, height: 1180 },
  ];

  for (const vp of viewports) {
    await page.setViewportSize(vp);
    await waitFrames(page, 2);

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(
      overflow.scrollWidth,
      `zero horizontal overflow at ${vp.width}x${vp.height}`,
    ).toBeLessThanOrEqual(overflow.clientWidth + 1);

    const projectsBtn = page.getByTestId('btn-projects');
    const settingsBtn = page.getByTestId('btn-settings');
    await expect(projectsBtn).toBeVisible();
    await expect(settingsBtn).toBeVisible();

    const pBox = (await projectsBtn.boundingBox())!;
    const sBox = (await settingsBtn.boundingBox())!;

    // Both >= 44x44px
    expect(pBox.width).toBeGreaterThanOrEqual(44);
    expect(pBox.height).toBeGreaterThanOrEqual(44);
    expect(sBox.width).toBeGreaterThanOrEqual(44);
    expect(sBox.height).toBeGreaterThanOrEqual(44);

    // Both inside viewport bounds
    expect(pBox.x).toBeGreaterThanOrEqual(0);
    expect(pBox.y).toBeGreaterThanOrEqual(0);
    expect(pBox.x + pBox.width).toBeLessThanOrEqual(vp.width + 1);
    expect(pBox.y + pBox.height).toBeLessThanOrEqual(vp.height + 1);

    expect(sBox.x).toBeGreaterThanOrEqual(0);
    expect(sBox.y).toBeGreaterThanOrEqual(0);
    expect(sBox.x + sBox.width).toBeLessThanOrEqual(vp.width + 1);
    expect(sBox.y + sBox.height).toBeLessThanOrEqual(vp.height + 1);

    // Bounding boxes do not overlap
    const overlapX = pBox.x < sBox.x + sBox.width && pBox.x + pBox.width > sBox.x;
    const overlapY = pBox.y < sBox.y + sBox.height && pBox.y + pBox.height > sBox.y;
    expect(overlapX && overlapY, `buttons do not overlap at ${vp.width}x${vp.height}`).toBe(false);

    if (vp.width === 375 && vp.height === 667) {
      await settingsBtn.click();
      const modal = page.getByTestId('settings-modal');
      await expect(modal).toBeVisible();
      await settled(page);

      const mBox = (await modal.boundingBox())!;
      expect(mBox.x).toBeGreaterThanOrEqual(0);
      expect(mBox.x + mBox.width).toBeLessThanOrEqual(vp.width + 1);

      const mOverflow = await modal.evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }));
      expect(mOverflow.scrollWidth).toBeLessThanOrEqual(mOverflow.clientWidth + 1);

      await page.getByTestId('settings-modal-close').click();
      await expect(modal).toHaveCount(0);
    }
  }

  expect(errors).toEqual([]);
});
