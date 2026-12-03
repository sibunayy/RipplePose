import { test, expect } from '@playwright/test';

test('pose survives reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('./?e2e');
  await expect(page.getByTestId('app-shell')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple);

  const q: [number, number, number, number] = [0.1, 0.2, 0.3, 0.9273618495495704];
  await page.evaluate((quat) => {
    window.__ripple!.rotateBone('char-1', 'leftUpperArm', quat);
    window.dispatchEvent(new Event('pagehide')); // force the autosave flush
  }, q);
  // Let the async IndexedDB write settle before navigating away.
  await page.waitForFunction(
    () =>
      new Promise<boolean>((resolve) => {
        const req = indexedDB.open('keyval-store');
        req.onsuccess = () => {
          const g = req.result.transaction('keyval').objectStore('keyval').get('ripplepose:autosave:v1');
          g.onsuccess = () => resolve(g.result?.objects?.['char-1']?.pose?.leftUpperArm !== undefined);
          g.onerror = () => resolve(false);
        };
        req.onerror = () => resolve(false);
      }),
  );

  // Let the initial MakeHuman pack / studio.hdr fetches settle so WebKit doesn't log
  // aborted-fetch "access control checks" errors when reloading.
  await page.waitForLoadState('networkidle');

  await page.reload();
  await page.waitForFunction(() => !!window.__ripple);
  const got = await page.evaluate(() => window.__ripple!.getCharacter('char-1')!.pose.leftUpperArm);
  expect(got).toBeDefined();
  q.forEach((v, i) => expect(Math.abs(got![i]! - v)).toBeLessThan(1e-6));
  expect(errors).toEqual([]);
});
