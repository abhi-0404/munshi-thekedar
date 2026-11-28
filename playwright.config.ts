import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Two servers: the real Munshi server (API + SQLite, no Sarvam key) and a static host under a sub-path
// with no /api, which makes the app fall back to browser storage. Override ports with E2E_PORT / E2E_STATIC_PORT.
const PORT = Number(process.env.E2E_PORT) || 18080;
const STATIC_PORT = Number(process.env.E2E_STATIC_PORT) || 18081;
export const STATIC_BASE = '/munshi-thekedar/';

const dbPath = join(tmpdir(), `munshi-e2e-${PORT}.db`);

export default defineConfig({
  testDir: './test/e2e',
  testMatch: '**/*.spec.ts',
  // One shared server database, so tests run one at a time and each starts with a demo reset.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'en-IN',
  },
  projects: [
    {
      name: 'mobile',
      testIgnore: '**/static.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 360, height: 780 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 2,
        baseURL: `http://127.0.0.1:${PORT}`,
      },
    },
    {
      name: 'desktop',
      testIgnore: '**/static.spec.ts',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, baseURL: `http://127.0.0.1:${PORT}` },
    },
    {
      name: 'static',
      testMatch: '**/static.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 360, height: 780 },
        isMobile: true,
        hasTouch: true,
        baseURL: `http://127.0.0.1:${STATIC_PORT}${STATIC_BASE}`,
      },
    },
  ],
  webServer: [
    {
      // pnpm build, then node server/index.ts on a temp DB with no SARVAM_API_KEY (see start-server.ts).
      command: 'node test/e2e/start-server.ts',
      url: `http://127.0.0.1:${PORT}/api/health`,
      env: { PORT: String(PORT), DB_PATH: dbPath, SARVAM_API_KEY: '' },
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      // Builds with BASE=/munshi-thekedar/ into a temp folder and serves it with no /api (see static-server.ts).
      command: 'node test/e2e/static-server.ts',
      url: `http://127.0.0.1:${STATIC_PORT}${STATIC_BASE}`,
      env: { E2E_STATIC_PORT: String(STATIC_PORT), E2E_STATIC_BASE: STATIC_BASE },
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
});
