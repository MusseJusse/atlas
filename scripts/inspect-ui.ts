import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

// Opens every route, viewport, and theme of dist/ and reports overflow and errors as JSON. Exits 1 on any error.
const { values } = parseArgs({
  options: {
    routes: { type: 'string', default: '/' },
    viewports: { type: 'string', default: '1440x1000' },
    themes: { type: 'string', default: 'light' },
    screenshots: { type: 'string' },
    eval: { type: 'string' },
  },
});

const server = await preview({ preview: { host: '127.0.0.1', port: 4390 }, logLevel: 'error' });
const base = server.resolvedUrls?.local[0];
const browser = await chromium.launch();
if (values.screenshots) await mkdir(values.screenshots, { recursive: true });

async function inspect(route: string, viewport: string, theme: string) {
  const [width = NaN, height = NaN] = viewport.split('x').map(Number);
  const page = await browser.newPage({ viewport: { width, height } });
  const errors: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript((theme) => localStorage.setItem('benchmark-theme', theme), theme);
  await page.route('**/_vercel/**', (request) => request.fulfill({ status: 204 }));
  await page.goto(new URL(route, base).href, { waitUntil: 'networkidle' });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  const result: unknown = values.eval ? await page.evaluate(values.eval) : undefined;
  const name = `${route.replace(/\W+/g, '-')}_${viewport}_${theme}.png`;
  if (values.screenshots) await page.screenshot({ path: join(values.screenshots, name) });
  await page.close();
  return { route, viewport, theme, overflow, errors, result };
}

try {
  const report = await Promise.all(values.routes.split(',').flatMap((route) =>
    values.viewports.split(',').flatMap((viewport) => values.themes.split(',').map((theme) => inspect(route, viewport, theme)))));
  console.log(JSON.stringify(report, null, 2));
  if (report.some(({ errors }) => errors.length)) process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
