import { defineConfig } from '@playwright/test';
import { APPS } from './support/env.mjs';

export default defineConfig({
  testDir: './specs',
  // Every spec creates its own e2e_test_* workspace, so files can run side by side; steps in a file run in order.
  fullyParallel: false,
  workers: Number(process.env.E2E_WORKERS || 1),
  retries: 1, // a slow machine can miss a function's cold start; a real bug fails twice
  timeout: 90_000,
  expect: { timeout: 15_000 },
  globalSetup: './support/global-setup.mjs',
  globalTeardown: './support/global-teardown.mjs',
  outputDir: process.env.E2E_OUTPUT ?? './test-results',
  reporter: [['list'], ['json', { outputFile: process.env.E2E_REPORT ?? './reports/last.json' }]],
  use: {
    channel: process.env.E2E_CHANNEL ?? 'chrome',
    viewport: { width: 1440, height: 950 },
    locale: 'ar-EG',
    timezoneId: 'Africa/Cairo',
    serviceWorkers: 'block',
    actionTimeout: 15_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: { command: 'node support/serve.mjs', url: APPS.admin, reuseExistingServer: true, timeout: 20_000 },
});
