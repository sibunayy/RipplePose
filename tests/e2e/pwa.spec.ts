import { test, expect } from '@playwright/test';

test('app loads offline after first visit', async ({ browser, baseURL }) => {
  // Only this test's context needs the service worker; others keep the default.
  const context = await browser.newContext({ serviceWorkers: 'allow' });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(`${baseURL}?e2e`);
  await expect(page.getByTestId('app-shell')).toBeVisible();
  // The worker must be active and in control before the network goes away.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((res) => navigator.serviceWorker.addEventListener('controllerchange', () => res(), { once: true }));
    }
  });
  // Precache install (shell + models) finishes with activation; the model is cached.
  await page.waitForFunction(async () => {
    const keys = await caches.keys();
    for (const k of keys) {
      const c = await caches.open(k);
      if ((await c.keys()).some((r) => r.url.endsWith('/models/mannequin.glb'))) return true;
    }
    return false;
  });

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('app-shell')).toBeVisible();
  await page.waitForFunction(() => !!window.__ripple?.getJointScreenPoint('char-1', 'hips'));
  expect(errors).toEqual([]);
  await context.close();
});

test('manifest and install metadata are in place', async ({ page, request, baseURL }) => {
  await page.goto('./?e2e');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();
  const res = await request.get(new URL(href!, baseURL).toString());
  const m = await res.json();
  expect(m).toMatchObject({
    name: 'RipplePose',
    display: 'standalone',
    orientation: 'any',
    background_color: '#16171a',
    theme_color: '#16171a',
    scope: '/RipplePose/',
    start_url: '/RipplePose/',
  });
  expect(m.icons.map((i: { sizes: string; purpose?: string }) => `${i.sizes}${i.purpose ? ':' + i.purpose : ''}`)).toEqual(
    expect.arrayContaining(['192x192', '512x512', '512x512:maskable']),
  );
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
  await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveAttribute('content', 'black-translucent');
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'RipplePose');
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', /icons\/apple-touch-icon\.png$/);
});
