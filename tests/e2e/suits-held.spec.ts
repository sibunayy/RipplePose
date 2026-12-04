import { test, expect } from '@playwright/test';
import { openStyleSubTab } from './helpers/ui';

test.setTimeout(90_000);

test('full suits and held items: choosing one wears it, choosing a top replaces the suit, and the textures load', async ({ page }) => {
  const failed: string[] = [];
  const wardrobe: string[] = [];
  page.on('requestfailed', (r) => failed.push(r.url()));
  page.on('response', (r) => r.url().includes('/wardrobe/') && wardrobe.push(`${r.status()} ${r.url().split('/').pop()}`));
  await page.goto('./?e2e');
  await page.waitForFunction(() => !!window.__ripple?.jointScreenPoint('char-1', 'hips'));
  await openStyleSubTab(page, 'clothes');

  const clothing = () => page.evaluate(() => window.__ripple!.getCharacter('char-1')!.clothing);
  await page.getByTestId('clothing-suit-heroine-suit-7').click();
  await expect.poll(async () => (await clothing())?.top).toBe('heroine-suit-7');
  await expect.poll(() => wardrobe.filter((w) => w.startsWith('200')).map((w) => w.split(' ')[1])).toEqual(
    expect.arrayContaining(['heroine-suit-7.bin.gz', 'heroine-suit-7.webp']),
  );

  await page.getByTestId('clothing-held-bow').click();
  await expect.poll(async () => (await clothing())?.held).toBe('bow');
  await expect.poll(() => wardrobe.some((w) => w === '200 bow.webp')).toBe(true);

  await page.getByTestId('clothing-top-tee').click();
  await expect.poll(async () => (await clothing())?.top).toBe('tee');
  await page.getByTestId('clothing-held-none').click();
  await expect.poll(async () => (await clothing())?.held ?? 'none').toBe('none');
  expect(failed).toEqual([]);
});
