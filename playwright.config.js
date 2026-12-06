import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/visual',
  snapshotDir: './tests/visual/snapshots',
  outputDir: './tests/visual/results',
  fullyParallel: true,
  // The signed-in tests sign in, load the chart/map libraries and wait for real charts, which outruns the 30s default.
  timeout: 90000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
  },
  webServer: [
    {
      // The backend stand-in: an in-memory seeded database behind the real middleware and route handlers.
      // Without it every /api call is ECONNREFUSED, the ticker stays empty and the screenshots do not show the real page.
      command: 'node scripts/dev-harness.mjs',
      port: 8788,
      reuseExistingServer: !process.env.CI,
      timeout: 60000,
    },
    {
      command: 'npm run preview -- --port 4173 --host 127.0.0.1',
      port: 4173,
      reuseExistingServer: !process.env.CI,
      timeout: 60000,
    },
  ],
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.02,
      animations: 'disabled',
    },
  },
});
