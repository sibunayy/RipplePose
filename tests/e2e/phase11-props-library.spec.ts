import { test, expect, type Page } from '@playwright/test';
import type { PropObject } from '../../src/doc/types';
import { openInspector, openTab, settled } from './helpers/ui';

test.describe.configure({ timeout: 90_000 });

async function boot(page: Page) {
  const errors: string[] = [];
  const failedRequests: string[] = [];

  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('requestfailed', (req) =>
    failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText ?? 'failed'})`),
  );

  await page.goto('./?e2e');
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  return { errors, failedRequests };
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

test('Pose Library controls and every category chip fit cleanly with zero horizontal overflow', async ({ page }) => {
  const { errors, failedRequests } = await boot(page);

  await openInspector(page);
  const poseTab = page.getByTestId('tab-pose');
  if ((await poseTab.getAttribute('aria-selected')) !== 'true') {
    await poseTab.click();
    await expect(poseTab).toHaveAttribute('aria-selected', 'true');
  }
  const libraryTab = page.getByTestId('tab-library');
  await expect(libraryTab).toBeVisible();
  await libraryTab.click();
  await expect(libraryTab).toHaveAttribute('aria-selected', 'true');
  await settled(page);

  await expect(page.locator('.pose-search-input')).toBeVisible();
  await expect(page.getByTestId('btn-save-pose')).toBeVisible();
  await expect(page.getByTestId('btn-pose-blend')).toBeVisible();

  const layout = await page.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>('[data-testid="inspector-panel"] .panel-scroll');
    if (!scroller) throw new Error('Inspector .panel-scroll container not found');
    const containerRect = scroller.getBoundingClientRect();

    const search = document.querySelector<HTMLElement>('.pose-search-input');
    const saveBtn = document.querySelector<HTMLElement>('[data-testid="btn-save-pose"]');
    const blendBtn = document.querySelector<HTMLElement>('[data-testid="btn-pose-blend"]');
    const chips = Array.from(document.querySelectorAll<HTMLElement>('.pose-library .pose-chip'));

    const measure = (label: string, el: HTMLElement | null) => {
      if (!el) throw new Error(`Missing element: ${label}`);
      const r = el.getBoundingClientRect();
      return {
        label,
        width: r.width,
        height: r.height,
        left: r.left,
        right: r.right,
      };
    };

    return {
      container: {
        left: containerRect.left,
        right: containerRect.right,
        scrollWidth: scroller.scrollWidth,
        clientWidth: scroller.clientWidth,
      },
      docOverflow: document.documentElement.scrollWidth - window.innerWidth,
      controls: [
        measure('.pose-search-input', search),
        measure('btn-save-pose', saveBtn),
        measure('btn-pose-blend', blendBtn),
      ],
      chips: chips.map((chip) => measure(`chip:${chip.textContent?.trim() ?? ''}`, chip)),
    };
  });

  expect(layout.chips.length).toBeGreaterThanOrEqual(10);
  expect(layout.container.scrollWidth - layout.container.clientWidth).toBeLessThanOrEqual(1);
  expect(layout.docOverflow).toBeLessThanOrEqual(0);

  for (const item of [...layout.controls, ...layout.chips]) {
    expect(item.width, `${item.label} width >= 36`).toBeGreaterThanOrEqual(36);
    expect(item.left, `${item.label} left within container`).toBeGreaterThanOrEqual(layout.container.left - 1);
    expect(item.right, `${item.label} right not cropped`).toBeLessThanOrEqual(layout.container.right + 1);
  }

  expect(failedRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('lightweight CC0 GLB props (sword & chair) load under 30 KB and switch clay swatches cleanly', async ({ page }) => {
  const { errors, failedRequests } = await boot(page);

  await openTab(page, 'scene');
  await page.getByTestId('add-tab-props').click();
  await expect(page.getByTestId('add-tab-props')).toHaveAttribute('aria-selected', 'true');

  // Add sword and verify its GLB response is HTTP 200 and < 30 KB.
  const swordResPromise = page.waitForResponse((res) => res.url().endsWith('/models/props/sword.glb'));
  const addSword = page.getByTestId('add-prop-sword');
  await addSword.scrollIntoViewIfNeeded();
  await addSword.click();
  const swordRes = await swordResPromise;
  expect(swordRes.status()).toBe(200);
  const swordBytes = (await swordRes.body()).byteLength;
  expect(swordBytes).toBeGreaterThan(0);
  expect(swordBytes).toBeLessThan(30 * 1024);

  const swordId = await page.evaluate(() => {
    const d = window.__ripple!.getDoc();
    return d.order.find((id) => {
      const o = d.objects[id];
      return o?.kind === 'prop' && o.prop === 'sword';
    });
  });
  expect(swordId).toBeTruthy();

  // Switch clay swatches on sword.
  for (const idx of [1, 2, 0]) {
    const swatch = page.getByTestId(`prop-variant-${idx}`);
    await swatch.scrollIntoViewIfNeeded();
    await swatch.click();
    await expect
      .poll(() =>
        page.evaluate((id) => (window.__ripple!.getDoc().objects[id] as PropObject | undefined)?.variant, swordId!),
      )
      .toBe(idx);
  }

  // Add chair and verify its GLB response is HTTP 200 and < 30 KB.
  const chairResPromise = page.waitForResponse((res) => res.url().endsWith('/models/props/chair.glb'));
  const addChair = page.getByTestId('add-prop-chair');
  await addChair.scrollIntoViewIfNeeded();
  await addChair.click();
  const chairRes = await chairResPromise;
  expect(chairRes.status()).toBe(200);
  const chairBytes = (await chairRes.body()).byteLength;
  expect(chairBytes).toBeGreaterThan(0);
  expect(chairBytes).toBeLessThan(30 * 1024);

  const chairId = await page.evaluate(() => {
    const d = window.__ripple!.getDoc();
    return d.order.find((id) => {
      const o = d.objects[id];
      return o?.kind === 'prop' && o.prop === 'chair';
    });
  });
  expect(chairId).toBeTruthy();

  // Switch clay swatch on chair.
  const chairSwatch = page.getByTestId('prop-variant-3');
  await chairSwatch.scrollIntoViewIfNeeded();
  await chairSwatch.click();
  await expect
    .poll(() =>
      page.evaluate((id) => (window.__ripple!.getDoc().objects[id] as PropObject | undefined)?.variant, chairId!),
    )
    .toBe(3);

  await waitFrames(page, 3);
  expect(failedRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('cross-character tap-to-attach hand works on a non-selected figure and survives immediate reload', async ({
  page,
}) => {
  const { errors, failedRequests } = await boot(page);

  await openTab(page, 'scene');
  await page.getByTestId('add-tab-figures').click();
  const addCharBtn = page.getByTestId('scene-add-char-btn');
  await addCharBtn.scrollIntoViewIfNeeded();
  await addCharBtn.click();

  const charIds = await page.evaluate(() => {
    const d = window.__ripple!.getDoc();
    return d.order.filter((id) => d.objects[id]?.kind === 'character');
  });
  expect(charIds).toHaveLength(2);
  const [char1Id, char2Id] = charIds as [string, string];

  await page.waitForFunction((id) => !!window.__ripple?.jointScreenPoint(id, 'leftHand'), char2Id);
  await waitFrames(page, 4);

  // Add a sword prop so the sword (NOT Character 2) is the selected/active object.
  await page.getByTestId('add-tab-props').click();
  const addSword = page.getByTestId('add-prop-sword');
  await addSword.scrollIntoViewIfNeeded();
  await addSword.click();

  const swordId = await page.evaluate(() => {
    const d = window.__ripple!.getDoc();
    return d.order.find((id) => {
      const o = d.objects[id];
      return o?.kind === 'prop' && o.prop === 'sword';
    });
  });
  expect(swordId).toBeTruthy();
  expect(await page.evaluate(() => window.__ripple!.getActiveObjectId())).toBe(swordId);

  // Enter tap-to-attach mode from Outliner.
  const attachBtn = page.getByTestId('prop-attach-btn');
  await attachBtn.scrollIntoViewIfNeeded();
  await attachBtn.click();
  await settled(page);

  // Both characters' left and right hand attach targets must be visible simultaneously.
  const c1L = page.getByTestId(`attach-target-${char1Id}-leftHand`);
  const c1R = page.getByTestId(`attach-target-${char1Id}-rightHand`);
  const c2L = page.getByTestId(`attach-target-${char2Id}-leftHand`);
  const c2R = page.getByTestId(`attach-target-${char2Id}-rightHand`);

  await expect(c1L).toBeVisible();
  await expect(c1R).toBeVisible();
  await expect(c2L).toBeVisible();
  await expect(c2R).toBeVisible();

  // Tap Character 2's Left Hand (non-selected figure!) via the canvas + gestureArbiter path.
  const c2LBox = await c2L.boundingBox();
  expect(c2LBox).toBeTruthy();
  await page.mouse.click(c2LBox!.x + c2LBox!.width / 2, c2LBox!.y + c2LBox!.height / 2);

  await expect
    .poll(() =>
      page.evaluate((id) => (window.__ripple!.getDoc().objects[id] as PropObject | undefined)?.attachment, swordId!),
    )
    .toMatchObject({ objectId: char2Id, bone: 'leftHand' });

  // Immediately reload with ZERO extra sleep for the 800ms autosave debounce.
  await page.reload();
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.waitForFunction((id) => !!window.__ripple?.jointScreenPoint(id, 'leftHand'), char2Id);

  // Attachment must still persist cleanly after reload (never detached!).
  const reloadedAttachment = await page.evaluate(
    (id) => (window.__ripple!.getDoc().objects[id] as PropObject | undefined)?.attachment,
    swordId!,
  );
  expect(reloadedAttachment).toBeTruthy();
  expect(reloadedAttachment?.objectId).toBe(char2Id);
  expect(reloadedAttachment?.bone).toBe('leftHand');

  // Outliner displays the attached holder label (Character 2 · Left Hand).
  await openTab(page, 'scene');
  const selectSword = page.getByTestId(`outliner-select-${swordId!}`);
  await selectSword.scrollIntoViewIfNeeded();
  await selectSword.click();

  const status = page.getByTestId('prop-attached-status');
  await status.scrollIntoViewIfNeeded();
  await expect(status).toBeVisible();
  await expect(status).toContainText('Character 2');
  await expect(status).toContainText('Left Hand');

  expect(failedRequests).toEqual([]);
  expect(errors).toEqual([]);
});
