import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run against the PRODUCTION BUILD of the app, with a mocked Supabase backend
 * (see e2e/fixtures/mockBackend.ts): no real network, no real project credentials.
 *
 * PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH lets a machine with a pre-installed Chromium (sandboxes, some CI images)
 * skip `playwright install`.
 */
const PORT = 4174;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;

export default defineConfig({
  testDir: './e2e',
  testMatch: /.*\.spec\.ts/,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1300, height: 850 },
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1300, height: 850 }, launchOptions: { executablePath } },
    },
  ],
  webServer: {
    // Separate output folder so a developer's normal `dist` is never overwritten by a mock-configured build.
    command: `npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    env: {
      VITE_SUPABASE_URL: 'http://mock.local',
      VITE_SUPABASE_ANON_KEY: 'anon',
    },
  },
});
