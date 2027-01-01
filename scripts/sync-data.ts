import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';
import { snapshotSchema, type BenchmarkSnapshot } from '../src/data/schema.ts';
import { compareSnapshots, describeChanges } from './model-updates.ts';
import { refreshBenchmarks } from './refresh-benchmarks.ts';

const snapshotFile = 'src/data/benchmarks.json';
const historyFile = 'src/data/changelog.json';
const dataFiles = [snapshotFile, historyFile];
const title = 'chore: sync model benchmark data';
const syncBranch = /^data\/model-sync-[a-f0-9]{8}$/;
const pullRequestSchema = z.object({
  url: z.url(),
  headRefName: z.string(),
  headRefOid: z.string().regex(/^[a-f0-9]{40}$/),
  isCrossRepository: z.boolean(),
});

export type CommandRunner = (command: string, args: string[], cwd: string) => Promise<string>;

/** Pass arguments directly to each executable, without interpreting them as shell code. */
export const runCommand: CommandRunner = async (command, args, cwd) => {
  const { stdout } = await promisify(execFile)(command, args, { cwd, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  return stdout.trim();
};

/** Whether the open PR already has this data. Throws if it holds anything else, since syncing replaces the branch. */
async function isUpToDate({ headRefName, headRefOid: head }: z.infer<typeof pullRequestSchema>, next: BenchmarkSnapshot, git: (...args: string[]) => Promise<string>) {
  await git('fetch', 'origin', headRefName);
  const changed = await git('diff', '--name-only', `origin/main...${head}`);
  if (changed.split('\n').some((path) => path && !dataFiles.includes(path)))
    throw new Error(`The sync PR contains non-data changes. Refusing to replace ${headRefName}.`);
  // New data on main since the PR branched would conflict, so rebuild even when the PR's data still matches.
  if (await git('diff', '--name-only', `${head}...origin/main`, '--', ...dataFiles)) return false;
  const pending = snapshotSchema.parse(JSON.parse(await git('show', `${head}:${snapshotFile}`)));
  return !compareSnapshots(pending, next, next.fetchedAt).changes.length;
}

/** Refresh from main in a disposable checkout, leaving the caller's branch and files alone. */
export async function syncData({ cwd = process.cwd(), run = runCommand, fetcher = fetch }: {
  cwd?: string;
  run?: CommandRunner;
  fetcher?: typeof fetch;
} = {}) {
  const root = await run('git', ['rev-parse', '--show-toplevel'], cwd);
  await run('git', ['fetch', 'origin', 'main'], root);
  const temporary = await mkdtemp(join(tmpdir(), 'atlas-data-sync-'));
  const workspace = join(temporary, 'checkout');
  await run('git', ['worktree', 'add', '--detach', workspace, 'origin/main'], root);
  try {
    const batch = await refreshBenchmarks({
      snapshotPath: pathToFileURL(join(workspace, snapshotFile)),
      historyPath: pathToFileURL(join(workspace, historyFile)),
      fetcher,
    });
    if (!batch.changes.length) {
      console.log('No data changes against main. No PR created or updated.');
      return null;
    }
    const summary = describeChanges(batch).join('\n\n');
    console.log(summary);

    const origin = await run('git', ['remote', 'get-url', 'origin'], root);
    const { nameWithOwner } = z.object({ nameWithOwner: z.string().min(1) })
      .parse(JSON.parse(await run('gh', ['repo', 'view', origin, '--json', 'nameWithOwner'], root)));
    const pr = (command: string, ...args: string[]) => run('gh', ['pr', command, ...args, '--repo', nameWithOwner], root);
    const open = z.array(pullRequestSchema).parse(JSON.parse(
      await pr('list', '--base', 'main', '--state', 'open', '--limit', '100', '--json', 'url,headRefName,headRefOid,isCrossRepository'),
    ));
    // Anyone can open a fork PR with a matching branch name.
    const [existing, ...extras] = open.filter((request) => !request.isCrossRepository && syncBranch.test(request.headRefName));
    if (extras.length) throw new Error('Multiple data sync PRs are open. Close the extras before syncing.');
    const branch = existing?.headRefName ?? `data/model-sync-${randomUUID().slice(0, 8)}`;

    if (existing) {
      const next = snapshotSchema.parse(JSON.parse(await readFile(join(workspace, snapshotFile), 'utf8')));
      if (await isUpToDate(existing, next, (...args) => run('git', args, root))) {
        console.log(`The latest data is already in ${existing.url}`);
        return existing.url;
      }
    }

    await run('pnpm', ['install', '--frozen-lockfile'], workspace);
    await run('pnpm', ['verify'], workspace);

    const bodyPath = join(temporary, 'pull-request.md');
    await writeFile(bodyPath, [
      'Atlas was behind Artificial Analysis. This brings the benchmark snapshot and changelog up to date.',
      summary,
      'Passed `pnpm verify` before pushing.',
      'Generated by pnpm data:sync. No model generated these data changes.\n',
    ].join('\n\n'));
    await run('git', ['add', '--', ...dataFiles], workspace);
    await run('git', ['commit', '-m', title], workspace);
    // Replace only the managed data branch, and fail if anyone updated it since our check.
    const lease = `--force-with-lease=refs/heads/${branch}:${existing?.headRefOid ?? ''}`;
    await run('git', ['push', lease, 'origin', `HEAD:refs/heads/${branch}`], workspace);
    const content = ['--title', title, '--body-file', bodyPath];
    if (existing) await pr('edit', existing.url, ...content);
    const url = existing ? existing.url : await pr('create', '--base', 'main', '--head', branch, ...content);
    console.log(url);
    return url;
  } finally {
    await run('git', ['worktree', 'remove', '--force', workspace], root);
    await rm(temporary, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await syncData();
