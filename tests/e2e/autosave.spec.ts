import { test, expect } from '@playwright/test';

test('pose survives reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  // every request still in flight (the page's and its workers'), so the reload waits for them
  const inflight = new Set<object>();
  page.on('request', (r) => inflight.add(r));
  page.on('requestfinished', (r) => inflight.delete(r));
  page.on('requestfailed', (r) => inflight.delete(r));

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
  // aborted-fetch "access control checks" errors when reloading. The pack is fetched by the
  // engine's worker, which 'networkidle' doesn't see: wait for the engine's first body too.
  // The engine's worker and the clothes and hair (fetched once the body is ready) are not covered
  // by 'networkidle': wait for the engine's first body, then for no request in flight for 500 ms.
  await page.waitForFunction(() => window.__ripple!.getMakeHumanPerf().runs > 0);
  await page.waitForLoadState('networkidle');
  await expect
    .poll(async () => {
      if (inflight.size > 0) return false;
      await page.waitForTimeout(500);
      return inflight.size === 0;
    })
    .toBe(true);

  await page.reload();
  await page.waitForFunction(() => !!window.__ripple);
  const got = await page.evaluate(() => window.__ripple!.getCharacter('char-1')!.pose.leftUpperArm);
  expect(got).toBeDefined();
  q.forEach((v, i) => expect(Math.abs(got![i]! - v)).toBeLessThan(1e-6));
  expect(errors).toEqual([]);
});
