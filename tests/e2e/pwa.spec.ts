import { test, expect, type Browser } from '@playwright/test';

/** Opens a context with the service worker allowed and waits until it controls the page. */
async function controlledPage(browser: Browser, baseURL: string | undefined) {
  // Only these tests' contexts need the service worker; others keep the default.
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
  // Precache install (shell + models + MakeHuman first-load files) finishes with activation.
  await page.waitForFunction(async () => {
    const keys = await caches.keys();
    for (const k of keys) {
      const c = await caches.open(k);
      if ((await c.keys()).some((r) => new URL(r.url).pathname.endsWith('/mh/base.bin.gz'))) return true;
    }
    return false;
  });
  return { context, page, errors };
}

test('the service worker precaches everything an offline launch needs', async ({ browser, baseURL }) => {
  const { context, page, errors } = await controlledPage(browser, baseURL);
  const missing = await page.evaluate(async () => {
    // Workbox keys precache entries with a revision query, so match on the path alone.
    const cached = async (url: string) => !!(await caches.match(new URL(url, location.href).href, { ignoreSearch: true }));
    const needed = [
      // Every navigation (any query, e.g. ?e2e) is answered with the precached index.html.
      'index.html',
      // The MakeHuman pack's first-load files (base mesh, rig, weights, neutral body targets).
      'mh/manifest.json',
      ...(await (await fetch('mh/manifest.json')).json() as { precache: string[] }).precache.map((p) => `mh/${p}`),
      'manifest.webmanifest',
      ...[...document.querySelectorAll<HTMLScriptElement>('script[src]')].map((s) => s.src),
      ...[...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"], link[rel="modulepreload"]')].map((l) => l.href),
    ];
    const out: string[] = [];
    for (const url of needed) if (!(await cached(url))) out.push(url);
    return out;
  });
  expect(missing).toEqual([]);
  expect(errors).toEqual([]);
  await context.close();
});

test('app loads offline after first visit', async ({ browser, baseURL, browserName }) => {
  // Playwright 1.63's WebKit fails every service-worker-served request once context.setOffline(true)
  // is set ("WebKit encountered an internal error"), even a literal Response from the worker:
  // https://github.com/microsoft/playwright/issues/42775 (fixed in Playwright 1.64). The precache
  // test above still runs on WebKit; this one runs on Chromium until the upgrade.
  test.fixme(browserName === 'webkit', 'Playwright 1.63 WebKit offline emulation breaks SW-served navigation (#42775)');
  const { context, page, errors } = await controlledPage(browser, baseURL);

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
