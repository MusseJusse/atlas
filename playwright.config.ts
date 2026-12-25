import { defineConfig } from '@playwright/test';

const port = process.env.PLAYWRIGHT_PORT ?? '4391';
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Playwright defaults to half the cores (2 on 4-vCPU CI runners); 4 saturates CI without thrashing.
  workers: process.env.CI ? 4 : undefined,
  use: { baseURL, viewport: { width: 1440, height: 1000 } },
  webServer: {
    command: `pnpm exec vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
