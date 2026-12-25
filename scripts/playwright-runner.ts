import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

interface ServerState {
  pid: number;
  wsEndpoint: string;
  idleTimeoutMs: number;
}

const defaultIdleTimeoutMs = 20 * 60 * 1000;
const statePath = resolve(dirname(fileURLToPath(import.meta.url)), '../.local/pw-test-browser.json');

function probeTcp(wsEndpoint: string, timeoutMs = 400): Promise<boolean> {
  return new Promise((resolveProbe) => {
    let url: URL;
    try {
      url = new URL(wsEndpoint);
    } catch {
      resolveProbe(false);
      return;
    }
    const port = Number(url.port);
    if (!port) {
      resolveProbe(false);
      return;
    }
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const socket = createConnection({ host, port });
    const done = (ok: boolean) => {
      socket.destroy();
      resolveProbe(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

async function readAliveEndpoint(): Promise<string | null> {
  if (!existsSync(statePath)) return null;
  try {
    const parsed = JSON.parse(await readFile(statePath, 'utf8')) as Partial<ServerState>;
    if (typeof parsed.wsEndpoint !== 'string') return null;
    if (!(await probeTcp(parsed.wsEndpoint))) return null;
    const now = new Date();
    await utimes(statePath, now, now).catch(() => undefined);
    return parsed.wsEndpoint;
  } catch {
    return null;
  }
}

async function ensureLocalBrowserEndpoint(): Promise<string> {
  const existing = await readAliveEndpoint();
  if (existing) return existing;

  await mkdir(dirname(statePath), { recursive: true });
  await rm(statePath, { force: true }).catch(() => undefined);

  const scriptPath = fileURLToPath(import.meta.url);
  const daemon = spawn(
    process.execPath,
    ['--experimental-strip-types', scriptPath, '--daemon'],
    { detached: true, stdio: 'ignore', env: process.env },
  );
  daemon.unref();

  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const endpoint = await readAliveEndpoint();
    if (endpoint) return endpoint;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Timed out waiting for local Playwright browser server.');
}

async function runDaemon() {
  await mkdir(dirname(statePath), { recursive: true });
  const server = await chromium.launchServer({ host: '127.0.0.1' });
  const tempPath = join(dirname(statePath), `.pw-test-browser.${process.pid}.tmp`);
  await writeFile(
    tempPath,
    `${JSON.stringify({ pid: process.pid, wsEndpoint: server.wsEndpoint(), idleTimeoutMs: defaultIdleTimeoutMs })}\n`,
  );
  await rename(tempPath, statePath);

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    clearInterval(timer);
    await rm(statePath, { force: true }).catch(() => undefined);
    await server.close().catch(() => undefined);
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());

  const timer = setInterval(async () => {
    try {
      const info = await stat(statePath);
      if (Date.now() - info.mtimeMs >= defaultIdleTimeoutMs) await shutdown();
    } catch {
      await shutdown();
    }
  }, 30_000);
  timer.unref();
}

async function main(args: string[]) {
  if (args[0] === '--daemon') {
    await runDaemon();
    return;
  }

  const env = { ...process.env };
  const useWarmBrowser = !env.CI && env.PLAYWRIGHT_COLD !== '1' && !env.PLAYWRIGHT_WS_ENDPOINT;
  if (useWarmBrowser) {
    try {
      env.PLAYWRIGHT_WS_ENDPOINT = await ensureLocalBrowserEndpoint();
    } catch {
      // Fall back to standard cold browser launch if local server startup fails.
    }
  }

  const suffix = process.platform === 'win32' ? '.cmd' : '';
  const bin = resolve(dirname(fileURLToPath(import.meta.url)), `../node_modules/.bin/playwright${suffix}`);
  const child = spawn(bin, ['test', ...args], { stdio: 'inherit', env });
  const exitCode = await new Promise<number>((resolveExit, rejectExit) => {
    child.on('error', rejectExit);
    child.on('close', (code) => resolveExit(code ?? 1));
  });
  process.exitCode = exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
