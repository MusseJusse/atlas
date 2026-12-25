import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Browser } from '@playwright/test';
import { ensureBrowserServer } from './browser-server.ts';
import { startStaticServer, type StaticServer } from './static-server.ts';

export interface ViewportSpec {
  width: number;
  height: number;
  label: string;
}

export interface InspectOptions {
  routes: string[];
  viewports: ViewportSpec[];
  themes: ('light' | 'dark')[];
  distDir: string;
  url?: string;
  screenshotsDir?: string;
  evalExpr?: string;
  concurrency: number;
  cold: boolean;
  allowErrors: boolean;
}

export interface PageCheckResult {
  route: string;
  viewport: string;
  theme: 'light' | 'dark';
  title: string;
  heading: string;
  domNodes: number;
  scrollWidth: number;
  innerWidth: number;
  horizontalOverflow: boolean;
  consoleErrors: string[];
  pageErrors: string[];
  durationMs: number;
  screenshot?: string;
  evalResult?: unknown;
}

function splitList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function parseViewport(spec: string): ViewportSpec {
  const match = /^(\d+)x(\d+)$/i.exec(spec.trim());
  if (!match) throw new Error(`Invalid viewport "${spec}". Expected WIDTHxHEIGHT (e.g. 390x844).`);
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (width < 100 || height < 100) throw new Error(`Viewport "${spec}" is too small.`);
  return { width, height, label: `${width}x${height}` };
}

export function parseInspectArgs(argv: string[]): InspectOptions {
  const options: InspectOptions = {
    routes: ['/'],
    viewports: [{ width: 1440, height: 1000, label: '1440x1000' }],
    themes: ['light'],
    distDir: 'dist',
    concurrency: 6,
    cold: false,
    allowErrors: false,
  };

  const nextValue = (index: number, flag: string) => {
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${flag}`);
    return value;
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--routes' || arg === '--route') {
      options.routes = splitList(nextValue(i++, arg));
    } else if (arg === '--viewports' || arg === '--viewport') {
      options.viewports = splitList(nextValue(i++, arg)).map(parseViewport);
    } else if (arg === '--themes' || arg === '--theme') {
      const themes = splitList(nextValue(i++, arg));
      for (const theme of themes) {
        if (theme !== 'light' && theme !== 'dark') {
          throw new Error(`Invalid theme "${theme}". Expected "light" or "dark".`);
        }
      }
      options.themes = themes as ('light' | 'dark')[];
    } else if (arg === '--dist') {
      options.distDir = nextValue(i++, arg);
    } else if (arg === '--url') {
      options.url = nextValue(i++, arg);
    } else if (arg === '--screenshots') {
      options.screenshotsDir = nextValue(i++, arg);
    } else if (arg === '--eval') {
      options.evalExpr = nextValue(i++, arg);
    } else if (arg === '--concurrency') {
      const parsed = Number(nextValue(i++, arg));
      if (!Number.isInteger(parsed) || parsed < 1) throw new Error('Invalid --concurrency value.');
      options.concurrency = parsed;
    } else if (arg === '--cold') {
      options.cold = true;
    } else if (arg === '--allow-errors') {
      options.allowErrors = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: pnpm inspect [options]',
          '  --routes /,/\\?page=compare    Comma-separated routes to inspect (default: /)',
          '  --viewports 390x844,1440x1000 Comma-separated viewports (default: 1440x1000)',
          '  --themes light,dark           Comma-separated themes (default: light)',
          '  --screenshots <dir>           Save PNG screenshots for each view',
          '  --eval "<js expression>"      Evaluate JS expression on each page',
          '  --url <http://...>            Inspect an existing server instead of dist/',
          '  --dist <dir>                  Built directory to serve (default: dist)',
          '  --concurrency <n>             Max parallel browser contexts (default: 6)',
          '  --cold                        Launch a fresh Chromium instead of the warm server',
          '  --allow-errors                Exit 0 even if console/page errors are detected',
        ].join('\n'),
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return options;
}

function slugify(value: string) {
  return value.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home';
}

async function runWithConcurrency<T, R>(items: readonly T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      results[index] = await worker(items[index]!);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function inspectUi(options: InspectOptions) {
  const totalStart = performance.now();

  let staticServer: StaticServer | null = null;
  const serverStart = performance.now();
  const baseUrl = options.url ?? (staticServer = await startStaticServer(options.distDir)).url;
  const serverMs = Math.round(performance.now() - serverStart);

  const connectStart = performance.now();
  let browser: Browser;
  let reusedBrowser = false;
  if (options.cold) {
    browser = await chromium.launch();
  } else {
    const serverState = await ensureBrowserServer();
    reusedBrowser = serverState.reused;
    browser = await chromium.connect(serverState.wsEndpoint);
  }
  const connectMs = Math.round(performance.now() - connectStart);

  if (options.screenshotsDir) await mkdir(resolve(options.screenshotsDir), { recursive: true });

  const jobs = options.routes.flatMap((route) =>
    options.viewports.flatMap((viewport) =>
      options.themes.map((theme) => ({ route, viewport, theme })),
    ),
  );

  const inspectStart = performance.now();
  try {
    const results = await runWithConcurrency(jobs, options.concurrency, async ({ route, viewport, theme }) => {
      const started = performance.now();
      const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
      try {
        await context.addInitScript((selectedTheme: string) => {
          localStorage.setItem('benchmark-theme', selectedTheme);
        }, theme);
        const page = await context.newPage();
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        page.on('console', (message) => {
          if (message.type() === 'error') consoleErrors.push(message.text());
        });
        page.on('pageerror', (error) => pageErrors.push(error.message));
        await page.route('**/_vercel/**', (r) => r.fulfill({ status: 204, body: '' }));
        await page.route('**/vitals.vercel-insights.com/**', (r) => r.fulfill({ status: 204, body: '' }));

        const targetUrl = new URL(route, baseUrl).href;
        await page.goto(targetUrl, { waitUntil: 'networkidle' });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

        const metrics = await page.evaluate(() => ({
          title: document.title,
          heading: document.querySelector('h1')?.textContent?.trim() ?? '',
          domNodes: document.querySelectorAll('*').length,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));

        let evalResult: unknown;
        if (options.evalExpr) {
          evalResult = await page.evaluate((expr: string) => (0, eval)(expr), options.evalExpr);
        }

        let screenshot: string | undefined;
        if (options.screenshotsDir) {
          screenshot = join(
            resolve(options.screenshotsDir),
            `${slugify(route)}_${viewport.label}_${theme}.png`,
          );
          await page.screenshot({ path: screenshot });
        }

        const result: PageCheckResult = {
          route,
          viewport: viewport.label,
          theme,
          ...metrics,
          horizontalOverflow: metrics.scrollWidth > metrics.innerWidth,
          consoleErrors,
          pageErrors,
          durationMs: Math.round(performance.now() - started),
          ...(screenshot ? { screenshot } : {}),
          ...(options.evalExpr ? { evalResult } : {}),
        };
        return result;
      } finally {
        await context.close();
      }
    });

    const inspectMs = Math.round(performance.now() - inspectStart);
    const totalMs = Math.round(performance.now() - totalStart);
    return {
      timing: { serverMs, connectMs, inspectMs, totalMs, reusedBrowser },
      results,
    };
  } finally {
    await browser.close().catch(() => undefined);
    await staticServer?.close().catch(() => undefined);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = parseInspectArgs(process.argv.slice(2));
  const report = await inspectUi(options);
  console.log(JSON.stringify(report, null, 2));
  const hasErrors = report.results.some((r) => r.consoleErrors.length > 0 || r.pageErrors.length > 0);
  if (hasErrors && !options.allowErrors) process.exitCode = 1;
}
