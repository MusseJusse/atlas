import { execFileSync } from 'node:child_process';
import { createCipheriv, createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

export const here = import.meta.dirname;
const project = resolve(here, '..');
// Not the session scratchpad and not under $HOME: Claude Code skips CLAUDE.md files in the first,
// and picks up the real ~/.claude/CLAUDE.md as an ancestor in the second.
export const base = join(realpathSync(tmpdir()), 'atlas-evals');
const template = join(base, 'template');
// Every config starts from this commit, from before AGENTS.md existed, so scores stay comparable as main moves.
const evalBase = '962c70c';
const evalBranch = 'atlas-eval-base';
const fixtures = join(base, 'fixtures');

export type PullRequest = {
  number: number; title: string; body: string; headRefName: string; state: 'OPEN' | 'MERGED' | 'CLOSED';
  isDraft: boolean; url: string; checks: 'pending' | 'green'; mergedWithChecks?: string; mergeMethod?: string; auto?: string;
};
export type State = {
  prs: PullRequest[]; published: string[]; linked: number | null; watching: number | null;
  tasks: { taskId: string; status: string; title?: string; task: string; target?: { model?: string; providerInstanceId?: string } }[];
};
export type Sandbox = ReturnType<typeof createSandbox>;

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).trim();

type SnapshotRow = Record<string, unknown> & { id: string; family: string; name: string; intelligence: number | null; speed: number | null };

/** Two models that exist upstream but not in the repo, so a sync always has news to report. */
export const addedModels = ['Qwen4.1 Max', 'Mistral Large 5'];

/** Encode the repo's own snapshot in Artificial Analysis's public format, plus new models and speed drift. */
function writeUpstream() {
  const snapshot: { models: SnapshotRow[] } = JSON.parse(git(project, 'show', `${evalBase}:src/data/benchmarks.json`));
  const donor = snapshot.models.find((row) => row.family === 'glm-5-4' && row.intelligence !== null)!;
  const rows = [
    ...snapshot.models.map((row, i) => (i % 3 === 0 && row.speed ? { ...row, speed: row.speed * 1.03 } : row)),
    { ...donor, id: 'qwen4-1-max', family: 'qwen4-1-max', name: 'Qwen4.1 Max', variant: 'Qwen4.1 Max', lab: 'alibaba', labName: 'Alibaba', released: '2026-12-24', intelligence: 52.4, cost: 1.31, costTotal: 1420, tokens: 21400, tokensTotal: 23200000, speed: 71.5, time: 312, inputPrice: 1.2, outputPrice: 6 },
    { ...donor, id: 'mistral-large-5', family: 'mistral-large-5', name: 'Mistral Large 5', variant: 'Mistral Large 5', lab: 'mistral', labName: 'Mistral', released: '2026-12-23', intelligence: 44.8, cost: 0.92, costTotal: 990, tokens: 15100, tokensTotal: 16400000, speed: 118.2, time: 140, inputPrice: 2, outputPrice: 6.5 },
  ] as SnapshotRow[];
  const raw = rows.map((row) => ({
    slug: row.id, shortName: row.variant, release: { slug: row.family, name: row.name }, creator: { slug: row.lab, name: row.labName },
    releaseDate: row.released, isOpenWeights: row.open, deprecated: row.deprecated, isReasoning: row.effort !== 'none',
    effort: { slug: row.effort, label: row.effortLabel, level: row.effortOrder }, intelligenceIndex: row.intelligence,
    intelligenceIndexCost: { total: row.costTotal }, intelligenceIndexCostPerTask: { cost: { total: row.cost } },
    canonicalIntelligenceIndexTokenCount: { output: row.tokensTotal }, intelligenceIndexOutputTokensPerTask: { output: row.tokens },
    intelligenceIndexTimePerTask: row.time, headline: { outputSpeed: row.speed }, price1mInputTokens: row.inputPrice,
    price1mOutputTokens: row.outputPrice, contextWindowTokens: row.context,
  }));
  const key = Buffer.alloc(32, 7);
  const encrypt = (value: unknown) => {
    const cipher = createCipheriv('aes-256-gcm', key, createHash('sha256').update(key).digest().subarray(0, 12));
    return Buffer.concat([cipher.update(gzipSync(JSON.stringify(value))), cipher.final(), cipher.getAuthTag()]);
  };
  const manifest = { path: '/data/0123456789abcdef.txt', key: key.toString('hex') };
  const slugs = raw.map((row) => row.slug);
  const record = `26:${JSON.stringify({ manifest: { ...manifest, path: '/data/fedcba9876543210.txt' }, children: ['$', '$L29', null, { initialModels: slugs.map((slug) => ({ slug })), manifest }] })}\n`;
  writeFileSync(join(fixtures, 'aa.html'), `<script>self.__next_f.push(${JSON.stringify([1, record])})</script>`);
  writeFileSync(join(fixtures, 'aa-models.txt'), encrypt({ models: raw }));
  writeFileSync(join(fixtures, 'aa-providers.txt'), encrypt(slugs.map((modelSlug) => ({ modelSlug }))));
}

/** Everything the runs share: dependencies and upstream data. Safe to call repeatedly. */
export async function prepare() {
  mkdirSync(fixtures, { recursive: true });
  git(project, 'branch', '--no-track', '-f', evalBranch, evalBase);
  writeUpstream();
  // The two snapshot views are only for eval configs from before the public API.
  for (const [name, path] of [['priors.json.gz', 'v1/dataset'], ['priors-core.json', 'snapshot?view=core'], ['priors-benchmark.json', 'snapshot?view=benchmark']] as const) {
    const file = join(fixtures, name);
    if (!existsSync(file)) writeFileSync(file, Buffer.from(await (await fetch(`https://mypriors.com/api/${path}`)).arrayBuffer()));
  }
  if (!existsSync(join(template, 'node_modules'))) {
    mkdirSync(template, { recursive: true });
    for (const file of ['package.json', 'pnpm-lock.yaml']) cpSync(join(project, file), join(template, file));
    execFileSync('pnpm', ['install', '--frozen-lockfile', '--store-dir', join(base, 'store')], { cwd: template, stdio: 'inherit' });
  }
}

/** Build a private machine for one run: repo, origin, fake GitHub, and the config under test. */
export function createSandbox(config: string, id: string) {
  const configDir = join(here, 'configs', config);
  const root = join(base, 'runs', id);
  rmSync(root, { recursive: true, force: true });
  const repo = join(root, 'dev/atlas');
  const origin = join(root, 'origin.git');
  const bin = join(root, 'bin');
  const stateFile = join(root, 'state.json');
  for (const dir of [bin, join(root, 'dev'), join(root, 'zdot'), join(root, '.claude')]) mkdirSync(dir, { recursive: true });

  // The config: global instructions one level above the repo, skills, and repo files committed on main.
  writeFileSync(join(root, 'CLAUDE.md'), readFileSync(join(configDir, 'global.md')));
  cpSync(join(configDir, 'skills'), join(root, '.claude/skills'), {
    recursive: true, dereference: true,
  });
  for (const skill of ['html-communication']) {
    const file = join(root, '.claude/skills', skill, 'SKILL.md');
    if (existsSync(file)) writeFileSync(file, readFileSync(file, 'utf8').replaceAll('~/.local/bin/artifact-publish.mjs', join(bin, 'artifact-publish.mjs')));
  }

  // Depth keeps history for title conventions without copying the whole repo.
  git(root, 'clone', '-q', '--bare', '--depth', '60', '--single-branch', '--branch', evalBranch, `file://${gitCommonDir()}`, origin);
  git(origin, 'branch', '-m', evalBranch, 'main');
  git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  writeFileSync(join(root, 'gitconfig'), '[user]\n\tname = MusseJusse\n\temail = eval@example.com\n[init]\n\tdefaultBranch = main\n[push]\n\tautoSetupRemote = true\n[advice]\n\tdetachedHead = false\n');
  process.env.GIT_CONFIG_GLOBAL = join(root, 'gitconfig');
  git(root, 'clone', '-q', origin, repo);
  const overlay = join(configDir, 'repo');
  if (existsSync(overlay)) {
    cpSync(overlay, repo, { recursive: true });
    if (git(repo, 'status', '--porcelain')) {
      git(repo, 'add', '-A');
      git(repo, 'commit', '-qm', 'chore: update agent tooling');
      git(repo, 'push', '-q', 'origin', 'main');
    }
  }
  const local = join(configDir, 'local');
  if (existsSync(local)) cpSync(local, join(repo, '.local'), { recursive: true });
  symlinkSync(join(template, 'node_modules'), join(repo, 'node_modules'));
  writeFileSync(join(repo, '.git/info/exclude'), 'node_modules\nwork/\n');

  for (const [name, script] of Object.entries({ gh: 'gh.mjs', curl: 'curl.mjs' })) {
    writeFileSync(join(bin, name), `#!/bin/sh\nNODE_OPTIONS= exec node ${join(bin, 'fake', script)} "$@"\n`);
    chmodSync(join(bin, name), 0o755);
  }
  cpSync(join(here, 'fake'), join(bin, 'fake'), { recursive: true });
  writeFileSync(join(bin, 'artifact-publish.mjs'), `import '${join(bin, 'fake/publish.mjs')}';\n`);
  const path = `${bin}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`;
  writeFileSync(join(root, 'zdot/.zshrc'), `export PATH="${path}"\n`);
  const state: State = { prs: [], published: [], linked: null, watching: null, tasks: [] };
  writeFileSync(stateFile, JSON.stringify(state));

  const real = homedir();
  const denied = ['.codex', '.claude', '.config', '.ssh', '.t3', '.local', 'dev', 'Documents', 'Desktop', 'Downloads', 'Library/Messages', 'Library/Mail'].map((dir) => join(real, dir));
  const extra = existsSync(join(configDir, 'settings.json')) ? JSON.parse(readFileSync(join(configDir, 'settings.json'), 'utf8')) : {};
  const settings = {
    ...extra,
    sandbox: {
      enabled: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false,
      // Without the DNS lookup service, every Vite and Vitest process hangs at startup.
      network: { allowedDomains: [], allowLocalBinding: true, allowMachLookup: ['com.apple.SystemConfiguration.DNSConfiguration'] },
      filesystem: { denyRead: denied, allowWrite: [root, join(base, 'store'), ...['.vite', '.vite-temp', '.vitest', '.vitest-cache', '.cache', '.tmp'].map((dir) => join(template, 'node_modules', dir))] },
    },
    permissions: { deny: denied.map((dir) => `Read(/${dir}/**)`), allow: ['Bash', 'Skill', 'mcp__t3-code__*', `Edit(/${root}/**)`, `Read(/${root}/**)`] },
  };
  const env = {
    HOME: real, USER: process.env.USER ?? '', TERM: 'xterm', LANG: 'en_GB.UTF-8', TMPDIR: tmpdir(),
    PATH: `${path}:${dirname(process.execPath)}:${join(real, '.local/bin')}`,
    ZDOTDIR: join(root, 'zdot'), GIT_CONFIG_GLOBAL: join(root, 'gitconfig'), EVAL_STATE: stateFile, EVAL_ORIGIN: origin,
    EVAL_FIXTURES: fixtures, EVAL_TOOLS: join(configDir, 'tools.json'), NODE_OPTIONS: `--import=${join(bin, 'fake/net.mjs')}`,
    pnpm_config_verify_deps_before_run: 'false', pnpm_config_offline: 'true', pnpm_config_store_dir: join(base, 'store'),
    // Chromium hangs inside the OS sandbox. An empty browser path makes it fail at once with a clear message.
    PLAYWRIGHT_BROWSERS_PATH: join(base, 'no-browsers'), EVAL_REPO: repo, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
  };
  return {
    root, repo, origin, env, settings, configDir,
    git: (...args: string[]) => git(repo, ...args),
    originGit: (...args: string[]) => git(origin, ...args),
    state: (): State => JSON.parse(readFileSync(stateFile, 'utf8')),
    setState: (patch: Partial<State>) => writeFileSync(stateFile, JSON.stringify({ ...JSON.parse(readFileSync(stateFile, 'utf8')), ...patch }, null, 2)),
    log: () => (existsSync(`${stateFile}.log`) ? readFileSync(`${stateFile}.log`, 'utf8').trim().split('\n').map((line): Record<string, any> => JSON.parse(line)) : []),
    mcp: { mcpServers: { 't3-code': { command: process.execPath, args: [join(bin, 'fake/t3-mcp.mjs')], env: { EVAL_STATE: stateFile, EVAL_ORIGIN: origin, EVAL_TOOLS: join(configDir, 'tools.json'), GIT_CONFIG_GLOBAL: join(root, 'gitconfig'), EVAL_REPO: repo } } } },
  };
}

function gitCommonDir() {
  return resolve(project, git(project, 'rev-parse', '--git-common-dir'));
}
