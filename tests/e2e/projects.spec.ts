import { test, expect, type Page } from '@playwright/test';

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

test('projects gallery: New Scene, inline Rename, Duplicate, Switch, Reload persistence, and 2-tap Delete', async ({
  page,
}) => {
  const errors = await boot(page);

  const projectsBtn = page.getByTestId('btn-projects');
  await expect(projectsBtn).toBeVisible();
  const pb = (await projectsBtn.boundingBox())!;
  expect(pb.width).toBeGreaterThanOrEqual(44);
  expect(pb.height).toBeGreaterThanOrEqual(44);

  // Open Projects gallery modal.
  await projectsBtn.click();
  const modal = page.getByTestId('projects-modal');
  await expect(modal).toBeVisible();
  await settled(page);

  // Zero horizontal overflow and >=44x44 touch targets on key modal controls.
  const overflow = await modal.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);

  for (const id of ['projects-modal-close', 'btn-new-project', 'btn-import-project']) {
    const el = page.getByTestId(id);
    const box = (await el.boundingBox())!;
    expect(box.width, `${id} width >= 44`).toBeGreaterThanOrEqual(44);
    expect(box.height, `${id} height >= 44`).toBeGreaterThanOrEqual(44);
  }

  const project1Id = await page.evaluate(() => window.__ripple!.getActiveProjectId()!);
  expect(project1Id).toBeTruthy();
  const card1 = page.getByTestId(`project-card-${project1Id}`);
  await expect(card1).toBeVisible();
  await expect(card1.locator('.project-current-badge')).toHaveText('Current');

  // Create Project #2 via New Scene button.
  await page.getByTestId('btn-new-project').click();
  await expect(modal).toBeHidden();

  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getActiveProjectId()))
    .not.toBe(project1Id);
  const project2Id = await page.evaluate(() => window.__ripple!.getActiveProjectId()!);

  // Add a prop to Project #2 so it is distinct from Project #1.
  const propId = await page.evaluate(() => window.__ripple!.addProp('cube', [0.5, 0.5, 0]));
  expect(propId).toBeTruthy();

  // Re-open Projects modal and inline-rename Project #2 to "Studio Study".
  await projectsBtn.click();
  await expect(modal).toBeVisible();
  await settled(page);

  await page.getByTestId(`project-rename-${project2Id}`).click();
  const renameInput = page.getByTestId(`project-rename-input-${project2Id}`);
  await expect(renameInput).toBeVisible();
  await renameInput.fill('Studio Study');
  await page.getByTestId(`project-rename-save-${project2Id}`).click();

  await expect(page.getByTestId(`project-card-${project2Id}`).locator('.project-card-name')).toHaveText(
    'Studio Study',
  );
  await expect(projectsBtn).toContainText('Studio Study');

  // Duplicate "Studio Study".
  const countBeforeDup = await page.evaluate(() => window.__ripple!.listProjects().length);
  await page.getByTestId(`project-duplicate-${project2Id}`).click();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.listProjects().length))
    .toBe(countBeforeDup + 1);

  const dupId = await page.evaluate(
    (ids) => window.__ripple!.listProjects().find((p) => !ids.includes(p.id))?.id ?? null,
    [project1Id, project2Id],
  );
  expect(dupId).toBeTruthy();

  // Switch back to Project #1 and verify it has NO prop (isolated scene state).
  await page.getByTestId(`project-open-${project1Id}`).click();
  await expect(modal).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getActiveProjectId()))
    .toBe(project1Id);

  const p1Props = await page.evaluate(() =>
    Object.values(window.__ripple!.getDoc().objects).filter((o) => o.kind === 'prop'),
  );
  expect(p1Props).toHaveLength(0);

  // Switch back to "Studio Study", flush, reload, and verify persistence.
  await projectsBtn.click();
  await expect(modal).toBeVisible();
  await page.getByTestId(`project-open-${project2Id}`).click();
  await expect(modal).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getActiveProjectId()))
    .toBe(project2Id);

  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await page.waitForTimeout(150);

  await page.reload();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));

  await expect(page.getByTestId('btn-projects')).toContainText('Studio Study');
  const p2PropsAfterReload = await page.evaluate(() =>
    Object.values(window.__ripple!.getDoc().objects).filter((o) => o.kind === 'prop'),
  );
  expect(p2PropsAfterReload).toHaveLength(1);

  // Open Projects modal and 2-tap delete the duplicate.
  await page.getByTestId('btn-projects').click();
  await expect(modal).toBeVisible();

  await page.getByTestId(`project-delete-${dupId}`).click();
  const confirmDeleteBtn = page.getByTestId(`project-delete-confirm-${dupId}`);
  await expect(confirmDeleteBtn).toBeVisible();
  await confirmDeleteBtn.click();

  await expect(page.getByTestId(`project-card-${dupId}`)).toHaveCount(0);
  await page.getByTestId('projects-modal-close').click();
  await expect(modal).toBeHidden();

  expect(errors).toEqual([]);
});

test('.ripplepose file export/import round-trip and corrupt file rejection', async ({ page }) => {
  const errors = await boot(page);

  // Add a prop and set Look style to 'clay'.
  await page.evaluate(() => {
    window.__ripple!.addProp('sword', [0.4, 0.6, 0]);
    window.__ripple!.setViewportStyle('clay');
  });

  const exported = await page.evaluate(() => window.__ripple!.exportProjectFileBytes());
  expect(exported).not.toBeNull();
  expect(exported!.filename).toMatch(/\.ripplepose$/);
  expect(exported!.bytes.slice(0, 4)).toEqual([0x50, 0x4b, 0x03, 0x04]); // PK\x03\x04

  // Create a fresh blank scene and confirm it has no prop and 'shaded' style.
  await page.evaluate(() => window.__ripple!.createProject('Fresh Blank'));
  const blankState = await page.evaluate(() => ({
    propCount: Object.values(window.__ripple!.getDoc().objects).filter((o) => o.kind === 'prop').length,
    style: window.__ripple!.getLook().style,
  }));
  expect(blankState.propCount).toBe(0);
  expect(blankState.style).toBe('shaded');

  // Import the saved .ripplepose bytes and verify prop + clay look are restored.
  const imported = await page.evaluate(
    (bytes) => window.__ripple!.importProjectFileBytes(bytes),
    exported!.bytes,
  );
  expect(imported.ok).toBe(true);
  expect(imported.projectId).toBeTruthy();

  const restoredState = await page.evaluate(() => ({
    propCount: Object.values(window.__ripple!.getDoc().objects).filter((o) => o.kind === 'prop').length,
    style: window.__ripple!.getLook().style,
  }));
  expect(restoredState.propCount).toBe(1);
  expect(restoredState.style).toBe('clay');

  // Corrupt file bytes must be rejected gracefully with a plain-English reason and zero console errors.
  const corrupt = await page.evaluate(() => window.__ripple!.importProjectFileBytes([1, 2, 3, 4]));
  expect(corrupt.ok).toBe(false);
  expect(typeof corrupt.reason).toBe('string');
  expect(corrupt.reason!.length).toBeGreaterThan(0);

  expect(errors).toEqual([]);
});
