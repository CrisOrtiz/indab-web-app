import { defineConfig, devices } from '@playwright/test';

// End-to-end tests: the real app (`ng serve`, development config) against the Auth and
// Firestore emulators with the real `firestore.rules`. Run with `npm run test:e2e`, which
// starts the emulators; Playwright starts the dev server.
const port = 4200;

function shardFromEnv(value: string | undefined): { current: number; total: number } | null {
  const match = /^(\d+)\/(\d+)$/.exec(value ?? '');
  return match ? { current: Number(match[1]), total: Number(match[2]) } : null;
}

export default defineConfig({
  testDir: 'e2e',
  // Every test resets the shared emulators, so run them one at a time.
  workers: 1,
  // Lets a shard take single tests (not only whole files), so CI's shards stay balanced. Each test
  // already starts from clean emulators (beforeEach), so the order between tests does not matter.
  fullyParallel: true,
  // CI splits the suite in parallel jobs, each with its own emulators: E2E_SHARD=1/2, 2/2.
  shard: shardFromEnv(process.env['E2E_SHARD']),
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    locale: 'es-CL',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Optional: use an already installed Chromium instead of `npx playwright install`.
        launchOptions: { executablePath: process.env['PLAYWRIGHT_CHROMIUM_PATH'] || undefined },
      },
    },
  ],
  webServer: {
    command: `npx ng serve --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env['CI'],
    timeout: 180_000,
  },
});
