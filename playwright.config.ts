import { defineConfig, devices } from '@playwright/test';

const ci = !!process.env.CI;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  // 1 worker per dedicated CI matrix runner avoids starving 2-core software-WebGL CPU; locally cap at 2 so concurrent 3D WebGL browsers don't max out the CPU.
  workers: ci ? 1 : 2,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173/RipplePose/',
    trace: 'off',
    // A service worker would answer requests before page.route sees them; only the PWA spec opts in.
    serviceWorkers: 'block',
  },
  webServer: {
    command: 'npm run build && npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173/RipplePose/',
    reuseExistingServer: !ci,
    timeout: 120_000,
  },
  projects: [
    { name: 'chromium-desktop', use: { ...devices['Desktop Chrome'] } },
    {
      // iPad Pro 11 metrics on the Chromium engine (browserName overridden).
      name: 'chromium-ipad',
      use: {
        ...devices['iPad Pro 11'],
        browserName: 'chromium',
        hasTouch: true,
        isMobile: true,
      },
    },
    ...(ci
      ? [
          { name: 'webkit-ipad', use: { ...devices['iPad Pro 11'] } },
          { name: 'webkit-iphone', use: { ...devices['iPhone 13'] } },
        ]
      : []),
  ],
});
