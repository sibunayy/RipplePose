import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openTab } from './helpers/ui';

/*
 * Phase 5: MakeHuman's 41 CC0 poses are in the library, filed by category, and apply exactly as
 * converted (not trimmed by the joint limits, which are on by default).
 */
test.describe.configure({ timeout: 60_000 });
const makehuman = JSON.parse(readFileSync('src/poses/catalog/makehuman.json', 'utf8')) as { id: string; name: string; pose: Record<string, number[]>; rootOffset: number[] }[];

test('MakeHuman poses: listed by category, searchable, applied unclamped in one undo step', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?e2e');
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  await openTab(page, 'library');
  const search = page.getByRole('searchbox', { name: 'Search poses' });
  await expect(search).toBeVisible();

  // all 41 are findable by their tag
  await search.fill('makehuman');
  await expect.poll(() => page.locator('[data-testid^="pose-card-mh-"]').count()).toBe(41);

  // the lotus pose sits in "Sitting"
  await search.fill('lotus');
  const chips = page.getByRole('group', { name: 'Pose categories' });
  const sitting = chips.getByRole('button', { name: 'Sitting', exact: true });
  await sitting.scrollIntoViewIfNeeded();
  await sitting.click();
  const card = page.getByTestId('pose-card-mh-callharvey3d-lotus');
  await expect(card).toBeVisible();
  const lotus = makehuman.find((p) => p.id === 'mh-callharvey3d-lotus')!;
  expect(await page.evaluate(() => window.__ripple!.getDoc().posing.jointLimits)).toBe(true);

  await card.getByRole('button', { name: lotus.name, exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.pose.leftLowerLeg ?? null))
    .toEqual(lotus.pose.leftLowerLeg);
  expect(await page.evaluate(() => window.__ripple!.getCharacter('char-1')!.poseRootOffset)).toEqual(lotus.rootOffset);

  // one undo step back to the relaxed pose
  await page.evaluate(() => window.__ripple!.undo());
  await expect
    .poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.pose.leftLowerLeg ?? null))
    .not.toEqual(lotus.pose.leftLowerLeg);
  expect(errors).toEqual([]);
});
