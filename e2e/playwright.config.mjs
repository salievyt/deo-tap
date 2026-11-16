// Local-only E2E: runs against scripts/dev-server.mjs with a fresh SQLite file.
// Never points at production. Build the client first (see e2e/README.md).
import { defineConfig, devices } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const port = Number(process.env.E2E_PORT || 8787);
const db = process.env.E2E_DB || join(tmpdir(), `deo-tap-e2e-${Date.now()}.sqlite`);
const stat = process.env.DEO_DEV_STATIC || '';
export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.mjs/,
  timeout: 300_000,
  expect: { timeout: 10_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  outputDir: join(tmpdir(), 'deo-tap-e2e-results'),
  use: { baseURL: `http://127.0.0.1:${port}`, trace: 'retain-on-failure', locale: 'ru-RU' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: `node scripts/dev-server.mjs "${db}" --port ${port}`,
    cwd: '..',
    env: { DEO_DEV_STATIC: stat },
    url: `http://127.0.0.1:${port}/readyz`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
