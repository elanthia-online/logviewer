import { defineConfig, devices } from '@playwright/test';

// CHROMIUM_PATH runs the tests on a Chromium already on the machine instead
// of the one Playwright downloads (npx playwright install chromium).
const executablePath = process.env.CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: 'test/e2e',
  timeout: 60_000,
  fullyParallel: true,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:8099',
    trace: 'off',
  },
  // npm run e2e runs Chromium; CI also runs Firefox and WebKit.
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath } } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'node tools/serve.mjs',
    env: { PORT: '8099' },
    url: 'http://localhost:8099',
    reuseExistingServer: !process.env.CI,
  },
});
