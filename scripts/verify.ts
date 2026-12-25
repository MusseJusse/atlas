import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface TaskResult {
  name: string;
  code: number;
  durationMs: number;
  output: string;
}

function binPath(cwd: string, name: string) {
  const suffix = process.platform === 'win32' ? '.cmd' : '';
  const local = join(cwd, 'node_modules', '.bin', `${name}${suffix}`);
  return existsSync(local) ? local : name;
}

export function runTask(
  name: string,
  command: string,
  args: string[],
  cwd = process.cwd(),
): Promise<TaskResult> {
  const started = performance.now();
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({
        name,
        code: code ?? 1,
        durationMs: Math.round(performance.now() - started),
        output: Buffer.concat(chunks).toString('utf8'),
      });
    });
  });
}

/** Run typecheck and Vite build in parallel (`--build`), or typecheck + unit tests + Vite build (+ optional browser tests). */
export async function verify(args: string[], cwd = process.cwd()): Promise<number> {
  const buildOnly = args.includes('--build');
  const includeBrowser = args.includes('--browser');
  const node = process.execPath;
  const tsc = binPath(cwd, 'tsc');
  const viteBin = join(cwd, 'node_modules', 'vite', 'bin', 'vite.js');
  const vitest = binPath(cwd, 'vitest');

  const viteArgs = existsSync(viteBin) ? [viteBin, 'build'] : ['build'];
  const viteCmd = existsSync(viteBin) ? node : binPath(cwd, 'vite');

  const checkPromise = runTask('check', tsc, ['-b'], cwd);
  const buildPromise = runTask('build', viteCmd, viteArgs, cwd);
  const testPromise = buildOnly ? null : runTask('test', vitest, ['run'], cwd);

  // Start browser tests as soon as the production bundle is ready, overlapping with any remaining check/unit work.
  const browserPromise = includeBrowser
    ? buildPromise.then((buildResult) =>
        buildResult.code === 0
          ? runTask('browser', node, ['--experimental-strip-types', join(cwd, 'scripts', 'playwright-runner.ts')], cwd)
          : { name: 'browser', code: 1, durationMs: 0, output: 'Skipped browser tests because vite build failed.\n' },
      )
    : null;

  const results = await Promise.all(
    [checkPromise, buildPromise, testPromise, browserPromise].filter(
      (promise): promise is Promise<TaskResult> => promise !== null,
    ),
  );

  const failed = results.filter((result) => result.code !== 0);
  if (failed.length) {
    for (const result of failed) {
      process.stderr.write(`\n--- ${result.name} failed (${result.durationMs}ms, exit ${result.code}) ---\n`);
      process.stderr.write(result.output);
    }
    return failed[0]!.code;
  }

  const summary = results.map((result) => `${result.name} ${result.durationMs}ms`).join(', ');
  console.log(`Passed: ${summary}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await verify(process.argv.slice(2));
}
