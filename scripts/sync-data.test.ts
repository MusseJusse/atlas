import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { runCommand, syncData } from './sync-data';
import { historySchema, snapshotSchema, fetchSnapshot } from './model-updates';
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
  const git = (...args: string[]) => runCommand('git', args, cwd);
  git('init', '--bare', templateRemote);
  git('init', '-b', 'main');
  git('config', 'user.name', 'Sync test');
  git('config', 'user.email', 'sync@example.com');
  git('config', 'commit.gpgsign', 'false');
  git('remote', 'add', 'origin', templateRemote);
  const { rows: next, fetcher } = sourceFixture([structuredClone(aaModels[0]!)]);
  next[0]!.release.name = 'Baseline';
  const baseline = { ...await fetchSnapshot(fetcher), fetchedAt: '2026-10-13T20:47:14.735Z' };
  await writeFile(join(cwd, 'src/data/benchmarks.json'), JSON.stringify(baseline));
  await writeFile(
    join(cwd, 'src/data/changelog.json'),
    JSON.stringify({
      source: 'https://slopalytics.com/',
      baselineFetchedAt: baseline.fetchedAt,
      updates: [],
    }),
  );
  await writeFile(join(cwd, 'README.md'), 'Original readme');
  git('add', '.');
  git('commit', '-m', 'Initial data');
  git('push', '-u', 'origin', 'main');
  git('switch', '-c', 'my-work');
  await writeFile(join(cwd, 'README.md'), 'My uncommitted work');
  await writeFile(join(cwd, 'notes.txt'), 'My untracked notes');
  templateOriginalHead = git('rev-parse', 'HEAD');
  templateOriginalStatus = git('status', '--porcelain');
});

afterEach(async () => {
  await Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

afterAll(async () => {
  if (templateDir) await rm(templateDir, { recursive: true, force: true });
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
  const git = (...args: string[]) => runCommand('git', args, cwd);
  const { rows: next, fetcher } = sourceFixture([structuredClone(aaModels[0]!)]);
  next[0]!.release.name = 'Baseline';
  const originalHead = templateOriginalHead;
  const originalStatus = templateOriginalStatus;
  const originalWorktrees = git('worktree', 'list', '--porcelain');
  let request: { url: string; headRefName: string; headRefOid: string } | undefined;
  let failValidation = false;
  let racePush = false;
  const url = 'https://github.com/example/benchmarks/pull/1';
  const run = vi.fn<typeof runCommand>().mockImplementation((command, args, commandCwd) => {
    if (command === 'pnpm') {
      if (args[0] === 'test' && failValidation) throw new Error('Validation failed');
      if (args[0] === 'test' && racePush && request)
        git('--git-dir', remote, 'update-ref', `refs/heads/${request.headRefName}`, originalHead);
      return '';
    }
    if (command !== 'gh') return runCommand(command, args, commandCwd);
    if (args[0] === 'auth') return '';
    if (args[0] === 'repo') return JSON.stringify({ nameWithOwner: 'example/benchmarks' });
    if (args[1] === 'list') {
      if (request)
        request.headRefOid = git('--git-dir', remote, 'rev-parse', `refs/heads/${request.headRefName}`);
      return JSON.stringify(request ? [request] : []);
    }
    if (args[1] === 'create') {
      const branch = args[args.indexOf('--head') + 1]!;
      request = {
        url,
        headRefName: branch,
        headRefOid: git('--git-dir', remote, 'rev-parse', `refs/heads/${branch}`),
      };
      return url;
    }
    if (args[1] === 'edit') return url;
    throw new Error(`Unexpected gh command: ${args.join(' ')}`);
  });
  async function expectCallerUntouched() {
    expect(git('branch', '--show-current')).toBe('my-work');
    expect(git('rev-parse', 'HEAD')).toBe(originalHead);
    expect(git('rev-parse', 'origin/main')).toBe(originalHead);
    expect(git('status', '--porcelain')).toBe(originalStatus);
    expect(git('worktree', 'list', '--porcelain')).toBe(originalWorktrees);
    expect(await readFile(join(cwd, 'README.md'), 'utf8')).toBe('My uncommitted work');
    expect(await readFile(join(cwd, 'notes.txt'), 'utf8')).toBe('My untracked notes');
  }
  return {
    cwd,
    directory,
    remote,
    git,
    next,
    run,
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

it('skips PRs and validation commands when the source matches main', async () => {
  const test = await fixture();
  expect(await syncData(test)).toBeNull();
  expect(test.run.mock.calls.some(([command]) => command === 'gh' || command === 'pnpm')).toBe(false);
  await test.expectCallerUntouched();
});

it('creates and updates one data PR, while repeated identical syncs do not push again', async () => {
  const test = await fixture();
  test.next[0]!.release.name = 'First update';
  expect(await syncData(test)).toBe(test.url);
  const branch = test.request().headRefName;
  const first = test.git('--git-dir', test.remote, 'rev-parse', `refs/heads/${branch}`);
  expect(await syncData(test)).toBe(test.url);
  expect(test.git('--git-dir', test.remote, 'rev-parse', `refs/heads/${branch}`)).toBe(first);
  expect(
    test.run.mock.calls.filter(([command, args]) => command === 'gh' && args[1] === 'create'),
  ).toHaveLength(1);
  expect(test.run.mock.calls.filter(([command]) => command === 'pnpm')).toHaveLength(4);

  test.next[0]!.release.name = 'Second update';
  expect(await syncData(test)).toBe(test.url);
  const show = (path: string) => test.git('--git-dir', test.remote, 'show', `refs/heads/${branch}:${path}`);
  expect(snapshotSchema.parse(JSON.parse(show('src/data/benchmarks.json'))).models[0]!.name).toBe(
    'Second update',
  );
  const updates = historySchema.parse(JSON.parse(show('src/data/changelog.json'))).updates;
  expect(updates).toHaveLength(1);
  expect(updates[0]!.changes[0]!.fields).toEqual([
    { field: 'name', before: 'Baseline', after: 'Second update' },
  ]);
  expect(
    test.run.mock.calls.filter(([command, args]) => command === 'gh' && args[1] === 'edit'),
  ).toHaveLength(1);
  await test.expectCallerUntouched();
});

it('does not push or open a PR if validation fails, and cleans up its worktree', async () => {
  const test = await fixture();
  test.next[0]!.release.name = 'Updated';
  test.failValidation();
  await expect(syncData(test)).rejects.toThrow('Validation failed');
  expect(test.git('--git-dir', test.remote, 'for-each-ref', '--format=%(refname)', 'refs/heads')).toBe(
    'refs/heads/main',
  );
  expect(test.run.mock.calls.some(([command, args]) => command === 'gh' && args[1] === 'create')).toBe(false);
  await test.expectCallerUntouched();
});

it('refuses to overwrite a sync branch if another push arrives during validation', async () => {
  const test = await fixture();
  test.next[0]!.release.name = 'First update';
  await syncData(test);
  test.next[0]!.release.name = 'Second update';
  test.racePush();
  await expect(syncData(test)).rejects.toThrow();
  expect(test.git('--git-dir', test.remote, 'rev-parse', `refs/heads/${test.request().headRefName}`)).toBe(
    test.originalHead,
  );
  expect(test.run.mock.calls.some(([command, args]) => command === 'gh' && args[1] === 'edit')).toBe(false);
  await test.expectCallerUntouched();
});

it('preserves non-data edits that someone adds to the managed PR branch', async () => {
  const test = await fixture();
  test.next[0]!.release.name = 'First update';
  await syncData(test);
  const branch = test.request().headRefName;
  const external = join(test.directory, 'external');
  test.git('worktree', 'add', '--detach', external, `origin/${branch}`);
  try {
    await writeFile(join(external, 'README.md'), 'A manual edit on the PR');
    runCommand('git', ['add', 'README.md'], external);
    runCommand('git', ['commit', '-m', 'Manual edit'], external);
    runCommand('git', ['push', 'origin', `HEAD:refs/heads/${branch}`], external);
  } finally {
    test.git('worktree', 'remove', '--force', external);
  }
  const head = test.git('--git-dir', test.remote, 'rev-parse', `refs/heads/${branch}`);
  test.next[0]!.release.name = 'Second update';
  await expect(syncData(test)).rejects.toThrow('non-data changes');
  expect(test.git('--git-dir', test.remote, 'rev-parse', `refs/heads/${branch}`)).toBe(head);
  expect(test.run.mock.calls.filter(([command]) => command === 'pnpm')).toHaveLength(4);
  await test.expectCallerUntouched();
});
