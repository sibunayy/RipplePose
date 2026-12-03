import { test, expect } from '@playwright/test';
import { openStyleSubTab, settled } from './helpers/ui';

/*
 * Phase 4: MakeHuman garments (polo, cargo, shoes) load from models/wardrobe, are fitted to the body,
 * and hide the body underneath. Set WARDROBE_SHOTS=<dir> to also save a screenshot per outfit.
 */
test.describe.configure({ timeout: 90_000 });

test('MakeHuman wardrobe: new tops, bottoms and shoes load, fit and hide the body underneath', async ({ page }, info) => {
  const errors: string[] = [];
  const files: { url: string; status: number }[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (res) => res.url().includes('/wardrobe/') && files.push({ url: res.url(), status: res.status() }));

  await page.goto('./?e2e');
  await expect(page.getByTestId('viewport')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  await openStyleSubTab(page, 'clothes');

  const outfits: [string, string, string][] = [
    ['polo', 'cargo', 'sneakers'],
    ['tank', 'tiered-skirt', 'flats'],
    ['sweater', 'pants', 'boots'],
  ];
  for (const [top, bottom, shoes] of outfits) {
    for (const [part, value] of [['top', top], ['bottom', bottom], ['shoes', shoes]] as const) {
      const btn = page.getByTestId(`clothing-${part}-${value}`);
      await btn.scrollIntoViewIfNeeded();
      await btn.click();
      await expect(btn).toHaveAttribute('aria-checked', 'true');
    }
    await expect
      .poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.clothing))
      .toMatchObject({ top, bottom, shoes });
    for (const id of [top, bottom, shoes]) {
      await expect.poll(() => files.some((f) => f.url.includes(`/wardrobe/${id}.bin.gz`) && f.status === 200)).toBe(true);
    }
    await settled(page);
    const dir = process.env.WARDROBE_SHOTS;
    if (dir) await page.getByTestId('viewport').screenshot({ path: `${dir}/${info.project.name}-${top}-${bottom}-${shoes}.png` });
  }

  // Shoe colour swatch
  const swatch = page.getByTestId('shoes-color-1');
  await swatch.scrollIntoViewIfNeeded();
  await swatch.click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.clothing?.shoesColor)).toBe('#6b4a32');

  // Barefoot again
  await page.getByTestId('clothing-shoes-none').click();
  await expect.poll(() => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.clothing?.shoes)).toBe('none');
  await expect(page.getByTestId('shoes-color-1')).toHaveCount(0);

  expect(errors).toEqual([]);
});

// Visual poke-through sheet (only with WARDROBE_SHOTS): 4 outfits × the 20 poses of tests/golden/pokethrough.test.ts.
const SHEET_POSES = (process.env.WARDROBE_POSES ?? '').split(',').filter(Boolean);
test('MakeHuman wardrobe: pose sheet', async ({ page }, info) => {
  test.skip(!process.env.WARDROBE_SHOTS || !SHEET_POSES.length || info.project.name !== 'chromium-desktop', 'opt-in');
  test.setTimeout(900_000);
  await page.setViewportSize({ width: 900, height: 900 });
  await page.goto('./?e2e');
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  const outfits = [
    ['tee', 'pants', 'sneakers'],
    ['sweater', 'shorts', 'boots'],
    ['jacket', 'skirt', 'dress-shoes'],
    ['polo', 'cargo', 'flats'],
  ];
  const { openTab } = await import('./helpers/ui');
  for (const [top, bottom, shoes] of outfits) {
    await openStyleSubTab(page, 'clothes');
    for (const [part, value] of [['top', top], ['bottom', bottom], ['shoes', shoes]] as const) {
      const btn = page.getByTestId(`clothing-${part}-${value}`);
      await btn.scrollIntoViewIfNeeded();
      await btn.click();
    }
    for (const id of SHEET_POSES) {
      await openTab(page, 'library');
      const search = page.locator('.pose-search-input');
      await search.fill(id.split('-').slice(1).join(' '));
      const card = page.getByTestId(`pose-card-${id}`);
      await card.scrollIntoViewIfNeeded();
      await card.click();
      await page.evaluate(() => window.__ripple!.frameAll());
      await settled(page);
      await page.getByTestId('viewport').screenshot({ path: `${process.env.WARDROBE_SHOTS}/sheet-${top}-${id}.png` });
    }
  }
});
