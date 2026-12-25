import { defineConfig } from '@playwright/test';

const port = process.env.PLAYWRIGHT_PORT ?? '4391';
const baseURL = `http://127.0.0.1:${port}`;
const wsEndpoint = process.env.PLAYWRIGHT_WS_ENDPOINT;

export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: true,
  workers: process.env.CI ? '100%' : undefined,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL,
    viewport: { width: 1440, height: 1000 },
    ...(wsEndpoint ? { connectOptions: { wsEndpoint } } : {}),
  },
  webServer: {
    command: `node --experimental-strip-types scripts/serve-dist.ts ${port}`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
