import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { parseInspectArgs, parseViewport } from './inspect-ui';
import { resolveStaticPath, startStaticServer } from './static-server';

const temps: string[] = [];

afterEach(async () => {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

it('serves static assets with MIME types, falls back to index.html, and rejects traversal', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atlas-static-'));
  temps.push(dir);
  await mkdir(join(dir, 'assets'), { recursive: true });
  await writeFile(join(dir, 'index.html'), '<!doctype html><h1>Atlas</h1>');
  await writeFile(join(dir, 'assets/app.js'), 'console.log(1);');

  expect(resolveStaticPath(dir, '/../../etc/passwd')).toBeNull();

  const server = await startStaticServer(dir);
  try {
    const html = await fetch(`${server.url}/`);
    expect(html.status).toBe(200);
    expect(html.headers.get('content-type')).toContain('text/html');
    expect(await html.text()).toContain('Atlas');

    const js = await fetch(`${server.url}/assets/app.js`);
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toContain('javascript');

    const spa = await fetch(`${server.url}/?page=compare`);
    expect(spa.status).toBe(200);
    expect(await spa.text()).toContain('Atlas');
  } finally {
    await server.close();
  }
});

it('parses inspect CLI flags and rejects malformed viewports or themes', () => {
  expect(parseViewport('390x844')).toEqual({ width: 390, height: 844, label: '390x844' });
  expect(() => parseViewport('wide')).toThrow();

  const parsed = parseInspectArgs([
    '--routes',
    '/,/?page=compare',
    '--viewports',
    '390x844,1440x1000',
    '--themes',
    'light,dark',
    '--screenshots',
    '.local/shots',
    '--concurrency',
    '4',
  ]);
  expect(parsed.routes).toEqual(['/', '/?page=compare']);
  expect(parsed.viewports.map((v) => v.label)).toEqual(['390x844', '1440x1000']);
  expect(parsed.themes).toEqual(['light', 'dark']);
  expect(parsed.screenshotsDir).toBe('.local/shots');
  expect(parsed.concurrency).toBe(4);

  expect(() => parseInspectArgs(['--themes', 'sepia'])).toThrow();
});
