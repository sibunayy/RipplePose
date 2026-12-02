import { expect, type Page } from '@playwright/test';

export type WorkflowTab = 'pose' | 'body' | 'scene' | 'studio';
export type PoseSubTab = 'controls' | 'library' | 'hands';
export type StudioSubTab = 'light' | 'camera' | 'look';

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

/**
 * Opens the inspector and switches to a workflow tab. `hands` and `library` are sub-pills inside
 * the Pose tab, so they select Pose first and then the pill.
 */
export async function openTab(page: Page, tab: WorkflowTab | 'hands' | 'library') {
  await openInspector(page);
  const parent: WorkflowTab = tab === 'hands' || tab === 'library' ? 'pose' : tab;
  const parentBtn = page.getByTestId(`tab-${parent}`);
  if ((await parentBtn.getAttribute('aria-selected')) !== 'true') {
    await parentBtn.click();
    await expect(parentBtn).toHaveAttribute('aria-selected', 'true');
  }
  if (tab === 'hands' || tab === 'library') {
    const pill = page.getByTestId(`tab-${tab}`);
    await expect(pill).toBeVisible();
    if ((await pill.getAttribute('aria-selected')) !== 'true') {
      await pill.click();
      await expect(pill).toHaveAttribute('aria-selected', 'true');
    }
  }
  await settled(page);
}

/** Opens Studio and picks its Light, Camera or Look sub-tab. */
export async function openStudio(page: Page, sub: StudioSubTab) {
  await openTab(page, 'studio');
  const subBtn = page.getByTestId(`studio-subtab-${sub}`);
  await expect(subBtn).toBeVisible();
  if ((await subBtn.getAttribute('aria-selected')) !== 'true') {
    await subBtn.click();
    await expect(subBtn).toHaveAttribute('aria-selected', 'true');
  }
  await settled(page);
}

/** Expands a collapsible `<Section>` by its visible title (for sections without a test id). */
export async function expandSectionByTitle(page: Page, title: string) {
  const toggle = page.locator('.rp-section__toggle', { hasText: title }).first();
  await toggle.scrollIntoViewIfNeeded();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  }
  await settled(page);
}

/** Expands a collapsible `<Section>` (by its test id) when it is collapsed. */
export async function expandSection(page: Page, testId: string) {
  const section = page.getByTestId(testId);
  await section.scrollIntoViewIfNeeded();
  const toggle = section.locator('.rp-section__toggle').first();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  }
  await settled(page);
}
