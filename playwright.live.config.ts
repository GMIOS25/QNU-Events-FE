import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.LIVE_BASE_URL?.trim() || 'http://127.0.0.1:5173';

/**
 * Live FE <-> BE smoke E2E configuration (QE-227).
 *
 * Intentionally separated from `playwright.config.ts` (mocked CI specs):
 * - Zero `page.route()` mocks.
 * - No `webServer` started automatically; targets a running FE+BE stack or staging URL.
 *
 * Modes:
 * - Read-only (safe on live staging):
 *     LIVE_READONLY=1 LIVE_BASE_URL=https://qnuevents.cuog-hub.me npm run e2e:live
 * - Full multi-role smoke (requires QNU-Events-BE running with `scripts/load-qa-dataset.ps1`):
 *     LIVE_BASE_URL=http://127.0.0.1:5173 LIVE_OWNER_USER=... LIVE_OWNER_PASS=... \
 *     LIVE_STUDENT_USER=... LIVE_STUDENT_PASS=... LIVE_BCS_USER=... LIVE_BCS_PASS=... \
 *     LIVE_ADMIN_USER=... LIVE_ADMIN_PASS=... npm run e2e:live
 */
export default defineConfig({
  testDir: './e2e-live',
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
