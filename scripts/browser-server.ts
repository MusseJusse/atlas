import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

export interface BrowserServerState {
  pid: number;
  wsEndpoint: string;
  startedAt: string;
  idleTimeoutMs: number;
}

const defaultIdleTimeoutMs = 20 * 60 * 1000;
const defaultStatePath = resolve(dirname(fileURLToPath(import.meta.url)), '../.local/browser-server.json');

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

export async function readBrowserServerState(statePath = defaultStatePath): Promise<BrowserServerState | null> {
  if (!existsSync(statePath)) return null;
  try {
    const parsed = JSON.parse(await readFile(statePath, 'utf8')) as Partial<BrowserServerState>;
    if (typeof parsed.pid !== 'number' || typeof parsed.wsEndpoint !== 'string') return null;
    if (!(await probeTcp(parsed.wsEndpoint))) return null;
    return {
      pid: parsed.pid,
      wsEndpoint: parsed.wsEndpoint,
      startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : '',
      idleTimeoutMs: typeof parsed.idleTimeoutMs === 'number' ? parsed.idleTimeoutMs : defaultIdleTimeoutMs,
    };
  } catch {
    return null;
  }
}

async function touchState(statePath: string) {
  const now = new Date();
  await utimes(statePath, now, now).catch(() => undefined);
}

/**
 * Reuse a warm local Playwright Chromium server (connects in ~65ms instead of ~5s cold launch),
 * or start one in the background with an automatic idle shutdown.
 */
export async function ensureBrowserServer({
  statePath = defaultStatePath,
  idleTimeoutMs = defaultIdleTimeoutMs,
  startupTimeoutMs = 20_000,
}: {
  statePath?: string;
  idleTimeoutMs?: number;
  startupTimeoutMs?: number;
} = {}): Promise<BrowserServerState & { reused: boolean }> {
  const existing = await readBrowserServerState(statePath);
  if (existing) {
    await touchState(statePath);
    return { ...existing, reused: true };
  }

  await mkdir(dirname(statePath), { recursive: true });
  await rm(statePath, { force: true }).catch(() => undefined);

  const scriptPath = fileURLToPath(import.meta.url);
  const child = spawn(
    process.execPath,
    ['--experimental-strip-types', scriptPath, 'daemon', statePath, String(idleTimeoutMs)],
    {
      detached: true,
      stdio: 'ignore',
      env: process.env,
    },
  );
  child.unref();

  const deadline = Date.now() + startupTimeoutMs;
  while (Date.now() < deadline) {
    const ready = await readBrowserServerState(statePath);
    if (ready) {
      await touchState(statePath);
      return { ...ready, reused: false };
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out after ${startupTimeoutMs}ms waiting for local Playwright browser server.`);
}

export async function stopBrowserServer(statePath = defaultStatePath): Promise<boolean> {
  const state = await readBrowserServerState(statePath);
  await rm(statePath, { force: true }).catch(() => undefined);
  if (!state) return false;
  try {
    process.kill(state.pid, 'SIGTERM');
  } catch {
    return false;
  }
  return true;
}

async function runDaemon(statePath: string, idleTimeoutMs: number) {
  await mkdir(dirname(statePath), { recursive: true });
  const browserServer = await chromium.launchServer({ host: '127.0.0.1' });
  const state: BrowserServerState = {
    pid: process.pid,
    wsEndpoint: browserServer.wsEndpoint(),
    startedAt: new Date().toISOString(),
    idleTimeoutMs,
  };
  const tempPath = join(dirname(statePath), `.browser-server.${process.pid}.tmp`);
  await writeFile(tempPath, `${JSON.stringify(state, null, 2)}\n`);
  await rename(tempPath, statePath);

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    clearInterval(timer);
    await rm(statePath, { force: true }).catch(() => undefined);
    await browserServer.close().catch(() => undefined);
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());

  const checkIntervalMs = Math.min(30_000, Math.max(1_000, Math.floor(idleTimeoutMs / 4)));
  const timer = setInterval(async () => {
    try {
      const info = await stat(statePath);
      if (Date.now() - info.mtimeMs >= idleTimeoutMs) await shutdown();
    } catch {
      await shutdown();
    }
  }, checkIntervalMs);
  timer.unref();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command = 'status', stateArg, idleArg] = process.argv.slice(2);
  const statePath = stateArg ? resolve(stateArg) : defaultStatePath;
  if (command === 'daemon') {
    await runDaemon(statePath, Number(idleArg) || defaultIdleTimeoutMs);
  } else if (command === 'start') {
    const state = await ensureBrowserServer({ statePath });
    console.log(JSON.stringify(state));
  } else if (command === 'stop') {
    const stopped = await stopBrowserServer(statePath);
    console.log(stopped ? 'Stopped local Playwright browser server.' : 'No local Playwright browser server running.');
  } else if (command === 'status') {
    const state = await readBrowserServerState(statePath);
    console.log(state ? JSON.stringify(state) : 'Not running.');
  } else {
    console.error('Usage: browser-server.ts start|stop|status');
    process.exitCode = 1;
  }
}
