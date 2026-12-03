import { expect, type Page } from '@playwright/test';

export type TopTab = 'selected' | 'scene' | 'studio';
export type WorkflowTab = TopTab | 'pose' | 'body' | 'style' | 'move' | 'hands' | 'library';
export type PoseSubTab = 'controls' | 'library' | 'hands';
export type StyleSubTab = 'hair' | 'clothes' | 'wearables';
export type SceneSubTab = 'layers' | 'add' | 'stage';
export type SceneAddSubTab = 'objects' | 'props' | 'animals' | 'import';
export type StudioSubTab = 'light' | 'camera' | 'look';
export type LightSubTab = 'presets' | 'lights';
export type CameraSubTab = 'lens' | 'focus' | 'shots';
export type LookSubTab = 'style' | 'tone' | 'fx';

/** Waits until no CSS transition or animation is running (a drawer or section has arrived). */
export async function settled(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
}

/** True when the Properties inspector is showing (docked in landscape, slid out in portrait). */
export async function isInspectorOpen(page: Page): Promise<boolean> {
  return (await page.getByTestId('inspector-panel').getAttribute('data-open')) === 'true';
}

/** Opens the Properties inspector via the real top-bar toggle if it is collapsed. */
export async function openInspector(page: Page) {
  if (!(await isInspectorOpen(page))) {
    await page.getByTestId('inspector-toggle').click();
    await expect(page.getByTestId('inspector-panel')).toHaveAttribute('data-open', 'true');
  }
  await settled(page);
}

/** Collapses the Properties inspector via the top-bar toggle if it is open (frees the canvas). */
export async function closeInspector(page: Page) {
  if (await isInspectorOpen(page)) {
    await page.getByTestId('inspector-toggle').click();
    await expect(page.getByTestId('inspector-panel')).toHaveAttribute('data-open', 'false');
  }
  await settled(page);
}

/** Collapses the slide-out drawer only in portrait, where it covers the canvas. Docked (landscape) stays. */
export async function closeDrawerIfPortrait(page: Page) {
  const layout = await page.getByTestId('app-shell').getAttribute('data-layout');
  if (layout === 'compact') await closeInspector(page);
}

async function selectTabButton(page: Page, testId: string) {
  const btn = page.getByTestId(testId);
  await expect(btn).toBeVisible();
  if ((await btn.getAttribute('aria-selected')) !== 'true') {
    await btn.click();
    await expect(btn).toHaveAttribute('aria-selected', 'true');
  }
}

/**
 * Opens the inspector and navigates to a context-first tab (or sub-tab inside Selected).
 * - Top tabs: `selected`, `scene`, `studio`
 * - Selected sub-tabs: `pose`, `body`, `style`, `move`
 * - Pose sub-pills: `hands`, `library`
 */
export async function openTab(page: Page, tab: WorkflowTab) {
  await openInspector(page);

  if (tab === 'selected' || tab === 'scene' || tab === 'studio') {
    await selectTabButton(page, `tab-${tab}`);
    await settled(page);
    return;
  }

  await selectTabButton(page, 'tab-selected');

  if (tab === 'body' || tab === 'style' || tab === 'move') {
    await selectTabButton(page, `tab-${tab}`);
    await settled(page);
    return;
  }

  // 'pose', 'hands', or 'library'
  await selectTabButton(page, 'tab-pose');
  if (tab === 'hands' || tab === 'library') {
    await selectTabButton(page, `tab-${tab}`);
  } else {
    const controlsPill = page.getByTestId('tab-pose-controls');
    if ((await controlsPill.count()) > 0 && (await controlsPill.isVisible())) {
      await selectTabButton(page, 'tab-pose-controls');
    }
  }
  await settled(page);
}

/** Opens Selected → Style and selects Hair, Clothes, or Wearables. */
export async function openStyleSubTab(page: Page, sub: StyleSubTab) {
  await openTab(page, 'style');
  await selectTabButton(page, `subtab-${sub}`);
  await settled(page);
}

/** Opens Scene and selects Layers, Add, or Stage. */
export async function openSceneSubTab(page: Page, sub: SceneSubTab) {
  await openTab(page, 'scene');
  await selectTabButton(page, `scene-tab-${sub}`);
  await settled(page);
}

/** Opens Scene → Add and selects Figure (objects), Props, Animals, or Import. */
export async function openSceneAdd(page: Page, sub: SceneAddSubTab) {
  await openSceneSubTab(page, 'add');
  await selectTabButton(page, `scene-subtab-${sub}`);
  await settled(page);
}

/** Opens Studio and picks Light, Camera, or Look (plus optional inner sub-tab). */
export async function openStudio(
  page: Page,
  sub: StudioSubTab,
  inner?: LightSubTab | CameraSubTab | LookSubTab,
) {
  await openTab(page, 'studio');
  await selectTabButton(page, `tab-${sub}`);
  if (inner) {
    await selectTabButton(page, `${sub}-subtab-${inner}`);
  }
  await settled(page);
}

/** Expands a collapsible `<Section>` by its visible title (no-ops if always expanded). */
export async function expandSectionByTitle(page: Page, title: string) {
  const toggle = page.locator('.rp-section__toggle', { hasText: title }).first();
  if ((await toggle.count()) === 0) return;
  await toggle.scrollIntoViewIfNeeded();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  }
  await settled(page);
}

/** Expands a collapsible `<Section>` (by its test id) when it is collapsed (no-ops if always expanded). */
export async function expandSection(page: Page, testId: string) {
  const section = page.getByTestId(testId);
  await section.scrollIntoViewIfNeeded();
  const toggle = section.locator('.rp-section__toggle').first();
  if ((await toggle.count()) === 0) return;
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  }
  await settled(page);
}
