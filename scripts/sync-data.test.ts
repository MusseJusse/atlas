import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { parseGithubRepo, runCommandAsync, syncData, type CommandRunner } from './sync-data';
import { historySchema, snapshotSchema } from '../src/data/schema';
import { fetchSnapshot } from './model-updates';
import { aaModels, sourceFixture } from './fixtures/aa-source';

const directories: string[] = [];
let templateDir = '';
let templateRemote = '';
let templateOriginalHead = '';
let templateOriginalStatus = '';

beforeAll(async () => {
  templateDir = await mkdtemp(join(tmpdir(), 'test-data-sync-template-'));
  const cwd = join(templateDir, 'repo');
  templateRemote = join(templateDir, 'remote.git');
  await mkdir(join(cwd, 'src/data'), { recursive: true });
  const git = (...args: string[]) => runCommandAsync('git', args, cwd);
  await Promise.all([git('init', '--bare', templateRemote), git('init', '-b', 'main')]);
  await git('config', 'user.name', 'Sync test');
  await git('config', 'user.email', 'sync@example.com');
  await git('config', 'commit.gpgsign', 'false');
  await git('remote', 'add', 'origin', templateRemote);
  const { rows: next, fetcher } = sourceFixture([structuredClone(aaModels[0]!)]);
  next[0]!.release.name = 'Baseline';
  const baseline = { ...(await fetchSnapshot(fetcher)), fetchedAt: '2026-10-13T20:47:14.735Z' };
  await Promise.all([
    writeFile(join(cwd, 'src/data/benchmarks.json'), JSON.stringify(baseline)),
    writeFile(
      join(cwd, 'src/data/changelog.json'),
      JSON.stringify({
        source: 'https://slopalytics.com/',
        baselineFetchedAt: baseline.fetchedAt,
        updates: [],
      }),
    ),
    writeFile(join(cwd, 'README.md'), 'Original readme'),
  ]);
  await git('add', '.');
  await git('commit', '-m', 'Initial data');
  await git('push', '-u', 'origin', 'main');
  await git('switch', '-c', 'my-work');
  await Promise.all([
    writeFile(join(cwd, 'README.md'), 'My uncommitted work'),
    writeFile(join(cwd, 'notes.txt'), 'My untracked notes'),
  ]);
  [templateOriginalHead, templateOriginalStatus] = await Promise.all([
    git('rev-parse', 'HEAD'),
    git('status', '--porcelain'),
  ]);
});

afterAll(async () => {
  await Promise.all(
    [...directories.splice(0), ...(templateDir ? [templateDir] : [])].map((path) =>
      rm(path, { recursive: true, force: true }),
    ),
  );
});

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'test-data-sync-'));
  directories.push(directory);
  await cp(templateDir, directory, { recursive: true });
  const cwd = join(directory, 'repo');
  const remote = join(directory, 'remote.git');
  const configPath = join(cwd, '.git/config');
  const config = await readFile(configPath, 'utf8');
  await writeFile(configPath, config.replace(templateRemote, remote));
  const git = (...args: string[]) => runCommandAsync('git', args, cwd);
  const { rows: next, fetcher } = sourceFixture([structuredClone(aaModels[0]!)]);
  next[0]!.release.name = 'Baseline';
  const originalHead = templateOriginalHead;
  const originalStatus = templateOriginalStatus;
  const originalWorktrees = await git('worktree', 'list', '--porcelain');
  let request: { url: string; headRefName: string; headRefOid: string } | undefined;
  let failValidation = false;
  let racePush = false;
  const url = 'https://github.com/example/benchmarks/pull/1';
  const calls: Array<[string, string[]]> = [];
  const run: CommandRunner = async (command, args, commandCwd) => {
    calls.push([command, args]);
    if (command === 'pnpm') {
      if (args[0] === 'test' && failValidation) throw new Error('Validation failed');
      if (args[0] === 'test' && racePush && request)
        await git('--git-dir', remote, 'update-ref', `refs/heads/${request.headRefName}`, originalHead);
      return '';
    }
    if (command !== 'gh') return runCommandAsync(command, args, commandCwd);
    if (args[0] === 'repo') return JSON.stringify({ nameWithOwner: 'example/benchmarks' });
    if (args[1] === 'list') {
      if (request)
        request.headRefOid = await git('--git-dir', remote, 'rev-parse', `refs/heads/${request.headRefName}`);
      return JSON.stringify(request ? [{ ...request, isCrossRepository: false }] : []);
    }
    if (args[1] === 'create') {
      const branch = args[args.indexOf('--head') + 1]!;
      request = {
        url,
        headRefName: branch,
        headRefOid: await git('--git-dir', remote, 'rev-parse', `refs/heads/${branch}`),
      };
      return url;
    }
    if (args[1] === 'edit') return url;
    throw new Error(`Unexpected gh command: ${args.join(' ')}`);
  };
  async function expectCallerUntouched() {
    const [branch, head, originMain, status, worktrees, readme, notes] = await Promise.all([
      git('branch', '--show-current'),
      git('rev-parse', 'HEAD'),
      git('rev-parse', 'origin/main'),
      git('status', '--porcelain'),
      git('worktree', 'list', '--porcelain'),
      readFile(join(cwd, 'README.md'), 'utf8'),
      readFile(join(cwd, 'notes.txt'), 'utf8'),
    ]);
    expect(branch).toBe('my-work');
    expect(head).toBe(originalHead);
    expect(originMain).toBe(originalHead);
    expect(status).toBe(originalStatus);
    expect(worktrees).toBe(originalWorktrees);
    expect(readme).toBe('My uncommitted work');
    expect(notes).toBe('My untracked notes');
  }
  return {
    cwd,
    directory,
    remote,
    git,
    next,
    run,
    calls,
    fetcher,
    url,
    originalHead,
    expectCallerUntouched,
    request: () => request!,
    failValidation: () => {
      failValidation = true;
    },
    racePush: () => {
      racePush = true;
    },
  };
}

it.concurrent('parses standard GitHub remote URLs without calling gh repo view', () => {
  expect(parseGithubRepo('https://github.com/MusseJusse/atlas.git')).toBe('MusseJusse/atlas');
  expect(parseGithubRepo('git@github.com:MusseJusse/atlas.git')).toBe('MusseJusse/atlas');
  expect(parseGithubRepo('https://github.com/MusseJusse/atlas')).toBe('MusseJusse/atlas');
  expect(parseGithubRepo('/tmp/remote.git')).toBeNull();
});

it.concurrent('skips PRs and validation commands when the source matches main', async () => {
  const test = await fixture();
  expect(await syncData(test)).toBeNull();
  expect(test.calls.some(([command]) => command === 'gh' || command === 'pnpm')).toBe(false);
  await test.expectCallerUntouched();
});

it.concurrent('creates and updates one data PR, while repeated identical syncs do not push again', async () => {
  const test = await fixture();
  test.next[0]!.release.name = 'First update';
  expect(await syncData(test)).toBe(test.url);
  const branch = test.request().headRefName;
  const first = await test.git('--git-dir', test.remote, 'rev-parse', `refs/heads/${branch}`);
  expect(await syncData(test)).toBe(test.url);
  expect(await test.git('--git-dir', test.remote, 'rev-parse', `refs/heads/${branch}`)).toBe(first);
  expect(
    test.calls.filter(([command, args]) => command === 'gh' && args[1] === 'create'),
  ).toHaveLength(1);
  expect(test.calls.filter(([command]) => command === 'pnpm')).toHaveLength(4);

  test.next[0]!.release.name = 'Second update';
  expect(await syncData(test)).toBe(test.url);
  const show = (path: string) => test.git('--git-dir', test.remote, 'show', `refs/heads/${branch}:${path}`);
  expect(snapshotSchema.parse(JSON.parse(await show('src/data/benchmarks.json'))).models[0]!.name).toBe(
    'Second update',
  );
  const updates = historySchema.parse(JSON.parse(await show('src/data/changelog.json'))).updates;
  expect(updates).toHaveLength(1);
  expect(updates[0]!.changes[0]!.fields).toEqual([
    { field: 'name', before: 'Baseline', after: 'Second update' },
  ]);
  expect(
    test.calls.filter(([command, args]) => command === 'gh' && args[1] === 'edit'),
  ).toHaveLength(1);
  await test.expectCallerUntouched();
});

it.concurrent('reuses root node_modules when pnpm-lock.yaml matches origin/main', async () => {
  const test = await fixture();
  const lockfile = "lockfileVersion: '9.0'\n";
  await test.git('checkout', 'main');
  await writeFile(join(test.cwd, 'pnpm-lock.yaml'), lockfile);
  await test.git('add', 'pnpm-lock.yaml');
  await test.git('commit', '-m', 'Add lockfile');
  await test.git('push', 'origin', 'main');
  await test.git('checkout', 'my-work');
  await writeFile(join(test.cwd, 'pnpm-lock.yaml'), lockfile);
  await mkdir(join(test.cwd, 'node_modules'), { recursive: true });

  test.next[0]!.release.name = 'Reuse deps update';
  expect(await syncData(test)).toBe(test.url);
  const pnpmCalls = test.calls
    .filter(([command]) => command === 'pnpm')
    .map(([, args]) => args[0]);
  expect(pnpmCalls.sort()).toEqual(['check', 'exec', 'test']);
});

it.concurrent('rebuilds an unchanged sync PR when the data on main has moved', async () => {
  const test = await fixture();
  test.next[0]!.release.name = 'First update';
  await syncData(test);
  const external = join(test.directory, 'external');
  await test.git('worktree', 'add', '--detach', external, 'origin/main');
  const path = join(external, 'src/data/benchmarks.json');
  await writeFile(path, JSON.stringify(JSON.parse(await readFile(path, 'utf8')), null, 2));
  await runCommandAsync('git', ['commit', '-am', 'Data change on main'], external);
  await runCommandAsync('git', ['push', 'origin', 'HEAD:refs/heads/main'], external);
  await test.git('worktree', 'remove', '--force', external);

  expect(await syncData(test)).toBe(test.url);
  const branch = test.request().headRefName;
  expect(await test.git('merge-base', 'origin/main', `origin/${branch}`)).toBe(await test.git('rev-parse', 'origin/main'));
});

it.concurrent('does not push or open a PR if validation fails, and cleans up its worktree', async () => {
  const test = await fixture();
  test.next[0]!.release.name = 'Updated';
  test.failValidation();
  await expect(syncData(test)).rejects.toThrow('Validation failed');
  expect(await test.git('--git-dir', test.remote, 'for-each-ref', '--format=%(refname)', 'refs/heads')).toBe(
    'refs/heads/main',
  );
  expect(test.calls.some(([command, args]) => command === 'gh' && args[1] === 'create')).toBe(false);
  await test.expectCallerUntouched();
});

it.concurrent('ignores a fork PR that uses a sync branch name', async () => {
  const test = await fixture();
  test.next[0]!.release.name = 'First update';
  const fork = { url: 'https://github.com/example/benchmarks/pull/2', headRefName: 'data/model-sync-deadbeef', headRefOid: 'a'.repeat(40), isCrossRepository: true };
  const run: CommandRunner = (command, args, cwd, inherit) =>
    command === 'gh' && args[1] === 'list' ? JSON.stringify([fork]) : test.run(command, args, cwd, inherit);
  expect(await syncData({ ...test, run })).toBe(test.url);
});

it.concurrent('refuses to overwrite a sync branch if another push arrives during validation', async () => {
  const test = await fixture();
  test.next[0]!.release.name = 'First update';
  await syncData(test);
  test.next[0]!.release.name = 'Second update';
  test.racePush();
  await expect(syncData(test)).rejects.toThrow();
  expect(
    await test.git('--git-dir', test.remote, 'rev-parse', `refs/heads/${test.request().headRefName}`),
  ).toBe(test.originalHead);
  expect(test.calls.some(([command, args]) => command === 'gh' && args[1] === 'edit')).toBe(false);
  await test.expectCallerUntouched();
});

it.concurrent('preserves non-data edits that someone adds to the managed PR branch', async () => {
  const test = await fixture();
  test.next[0]!.release.name = 'First update';
  await syncData(test);
  const branch = test.request().headRefName;
  const external = join(test.directory, 'external');
  await test.git('worktree', 'add', '--detach', external, `origin/${branch}`);
  try {
    await writeFile(join(external, 'README.md'), 'A manual edit on the PR');
    await runCommandAsync('git', ['add', 'README.md'], external);
    await runCommandAsync('git', ['commit', '-m', 'Manual edit'], external);
    await runCommandAsync('git', ['push', 'origin', `HEAD:refs/heads/${branch}`], external);
  } finally {
    await test.git('worktree', 'remove', '--force', external);
  }
  const head = await test.git('--git-dir', test.remote, 'rev-parse', `refs/heads/${branch}`);
  test.next[0]!.release.name = 'Second update';
  await expect(syncData(test)).rejects.toThrow('non-data changes');
  expect(await test.git('--git-dir', test.remote, 'rev-parse', `refs/heads/${branch}`)).toBe(head);
  expect(test.calls.filter(([command]) => command === 'pnpm')).toHaveLength(4);
  await test.expectCallerUntouched();
});
