import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';
import { compareSnapshots, snapshotSchema } from './model-updates.ts';
import { refreshBenchmarks } from './refresh-benchmarks.ts';

const execFileAsync = promisify(execFile);
const dataPaths = ['src/data/benchmarks.json', 'src/data/changelog.json'];
const title = 'chore: sync model benchmark data';
const syncBranch = /^data\/model-sync-[a-f0-9]{8}$/;
const pullRequestsSchema = z.array(
  z.object({
    url: z.url(),
    headRefName: z.string(),
    headRefOid: z.string().regex(/^[a-f0-9]{40}$/),
    isCrossRepository: z.boolean(),
  }),
);

export type CommandRunner = (
  command: string,
  args: string[],
  cwd: string,
  inherit?: boolean,
) => string | Promise<string>;

/** Pass arguments directly to each executable, without interpreting them as shell code. */
export function runCommand(command: string, args: string[], cwd: string, inherit = false) {
  return (
    execFileSync(command, args, { cwd, encoding: 'utf8', stdio: inherit ? 'inherit' : 'pipe' })?.trim() ?? ''
  );
}

/** Async version of `runCommand` so independent checks and git steps can overlap. */
export async function runCommandAsync(command: string, args: string[], cwd: string, inherit = false) {
  const { stdout, stderr } = await execFileAsync(command, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
  if (inherit) {
    if (stdout) process.stdout.write(stdout);
    if (stderr) process.stderr.write(stderr);
  }
  return stdout.trim();
}

/** Parse `owner/repo` directly from standard GitHub remote URLs without spawning `gh repo view`. */
export function parseGithubRepo(remoteUrl: string): string | null {
  const normalized = remoteUrl.trim().replace(/^git@([^:]+):/, 'https://$1/');
  const match = /^https?:\/\/github\.com\/([^/]+\/[^/]+?)(?:\.git)?\/?$/i.exec(normalized);
  return match?.[1] ?? null;
}

async function tryReuseNodeModules(root: string, workspace: string): Promise<boolean> {
  const rootModules = join(root, 'node_modules');
  const rootLock = join(root, 'pnpm-lock.yaml');
  const workspaceLock = join(workspace, 'pnpm-lock.yaml');
  if (!existsSync(rootModules) || !existsSync(rootLock) || !existsSync(workspaceLock)) return false;
  const [a, b] = await Promise.all([readFile(rootLock), readFile(workspaceLock)]);
  if (!a.equals(b)) return false;
  await symlink(rootModules, join(workspace, 'node_modules'), 'dir');
  return true;
}

/** Refresh from main in a disposable checkout, leaving the caller's branch and files alone. */
export async function syncData({
  cwd = process.cwd(),
  run = runCommandAsync,
  fetcher = fetch,
}: {
  cwd?: string;
  run?: CommandRunner;
  fetcher?: typeof fetch;
} = {}) {
  const root = await run('git', ['rev-parse', '--show-toplevel'], cwd);
  await run('git', ['fetch', 'origin', 'main'], root, true);
  const temporary = await mkdtemp(join(tmpdir(), 'atlas-data-sync-'));
  const workspace = join(temporary, 'checkout');
  let attached = false;
  try {
    await run('git', ['worktree', 'add', '--detach', workspace, 'origin/main'], root);
    attached = true;
    const snapshotPath = pathToFileURL(join(workspace, dataPaths[0]!));
    const historyPath = pathToFileURL(join(workspace, dataPaths[1]!));
    if (!existsSync(historyPath))
      throw new Error('origin/main does not have data sync support yet. Merge the feature PR first.');
    const batch = await refreshBenchmarks({ snapshotPath, historyPath, fetcher });
    if (!batch.changes.length) {
      console.log('No data changes against main. No PR created or updated.');
      return null;
    }
    const counts = ['added', 'updated', 'removed']
      .map((kind) => `${batch.changes.filter((change) => change.kind === kind).length} ${kind}`)
      .join(', ');
    console.log(`Changes against main: ${counts}.`);

    const origin = (await run('git', ['remote', 'get-url', 'origin'], root)).replace(/^git@([^:]+):/, 'https://$1/');
    const repository =
      parseGithubRepo(origin) ??
      z
        .object({ nameWithOwner: z.string().min(1) })
        .parse(JSON.parse(await run('gh', ['repo', 'view', origin, '--json', 'nameWithOwner'], root)))
        .nameWithOwner;
    const requests = pullRequestsSchema
      .parse(
        JSON.parse(
          await run(
            'gh',
            [
              'pr',
              'list',
              '--repo',
              repository,
              '--base',
              'main',
              '--state',
              'open',
              '--limit',
              '100',
              '--json',
              'url,headRefName,headRefOid,isCrossRepository',
            ],
            root,
          ),
        ),
      )
      // Anyone can open a fork PR with a matching branch name.
      .filter((pr) => !pr.isCrossRepository && syncBranch.test(pr.headRefName));
    if (requests.length > 1)
      throw new Error('Multiple data sync PRs are open. Close the extras before syncing.');
    const existing = requests[0];
    const branch = existing?.headRefName ?? `data/model-sync-${randomUUID().slice(0, 8)}`;

    if (existing) {
      await run('git', ['fetch', 'origin', branch], root);
      const [pathsOutput, mainMoved, pendingRaw, nextRaw] = await Promise.all([
        run('git', ['diff', '--name-only', `origin/main...${existing.headRefOid}`], root),
        run('git', ['diff', '--name-only', `${existing.headRefOid}...origin/main`, '--', ...dataPaths], root),
        run('git', ['show', `${existing.headRefOid}:${dataPaths[0]}`], root),
        readFile(snapshotPath, 'utf8'),
      ]);
      const paths = pathsOutput.split('\n').filter(Boolean);
      if (paths.some((path) => !dataPaths.includes(path)))
        throw new Error(`The sync PR contains non-data changes. Refusing to replace ${branch}.`);
      const pending = snapshotSchema.parse(JSON.parse(pendingRaw));
      const next = snapshotSchema.parse(JSON.parse(nextRaw));
      // New data on main since the PR branched would conflict, so rebuild even when the PR's data still matches.
      if (!mainMoved && !compareSnapshots(pending, next, batch.checkedAt).changes.length) {
        console.log(`The latest data is already in ${existing.url}`);
        return existing.url;
      }
    }

    const reusedDeps = await tryReuseNodeModules(root, workspace);
    if (!reusedDeps) {
      await run('pnpm', ['install', '--frozen-lockfile'], workspace, true);
    }

    await Promise.all(
      [['check'], ['test'], ['exec', 'vite', 'build']].map((args) => run('pnpm', args, workspace, true)),
    );

    const bodyPath = join(temporary, 'pull-request.md');
    await writeFile(
      bodyPath,
      `New or changed model data is available from the public Artificial Analysis dataset.\n\n` +
        `${counts}. Updates the benchmark snapshot and records the differences in the changelog.\n\n` +
        `Passed type checking, tests, and a production build before pushing.\n\n` +
        `After merging, rebuild the local site to publish the update.\n\n` +
        `Generated by pnpm data:sync. No model generated these data changes.\n`,
    );
    await run('git', ['add', '--', ...dataPaths], workspace);
    await run('git', ['commit', '-m', title], workspace, true);
    // Replace only the managed data branch, and fail if anyone updated it since our check.
    await run(
      'git',
      [
        'push',
        `--force-with-lease=refs/heads/${branch}:${existing?.headRefOid ?? ''}`,
        'origin',
        `HEAD:refs/heads/${branch}`,
      ],
      workspace,
      true,
    );
    if (existing) {
      await run(
        'gh',
        ['pr', 'edit', existing.url, '--repo', repository, '--title', title, '--body-file', bodyPath],
        root,
      );
      console.log(existing.url);
      return existing.url;
    }
    const url = await run(
      'gh',
      [
        'pr',
        'create',
        '--repo',
        repository,
        '--base',
        'main',
        '--head',
        branch,
        '--title',
        title,
        '--body-file',
        bodyPath,
      ],
      root,
    );
    console.log(url);
    return url;
  } finally {
    try {
      if (attached) await run('git', ['worktree', 'remove', '--force', workspace], root);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await syncData();
