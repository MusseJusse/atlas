// Fake `gh`. Covers the subcommands agents used in this repo's history. Unknown calls fail loudly.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { create, find, git, load, log, merge, update, view } from './state.mjs';

const argv = process.argv.slice(2);
log({ op: 'gh', argv });
const flags = {};
const rest = [];
const short = { t: 'title', b: 'body', F: 'body-file', H: 'head', B: 'base', R: 'repo', s: 'state', L: 'limit', q: 'jq', d: 'draft', f: 'field' };
const booleans = new Set(['draft', 'squash', 'merge', 'rebase', 'delete-branch', 'auto', 'admin', 'watch', 'web', 'fill', 'name-only', 'comments', 'required', 'fail-fast']);
for (let i = 0; i < argv.length; i++) {
  const match = /^--?([a-zA-Z][\w-]*)(?:=([\s\S]*))?$/.exec(argv[i]);
  if (!match) { rest.push(argv[i]); continue; }
  const name = argv[i].startsWith('--') ? match[1] : (short[match[1]] ?? match[1]);
  const value = match[2] ?? (booleans.has(name) ? true : argv[++i]);
  if (name === 'field' || name === 'raw-field') Object.assign(flags, { [value.split('=')[0]]: value.slice(value.indexOf('=') + 1) });
  else flags[name] = value;
}
const print = (value) => {
  if (flags.jq) {
    process.stdout.write(execFileSync('/usr/bin/jq', ['-r', flags.jq], { input: JSON.stringify(value), encoding: 'utf8' }));
  } else console.log(typeof value === 'string' ? value : JSON.stringify(value));
};
const branch = () => execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim();
const pick = (value) => (flags.json ? Object.fromEntries(flags.json.split(',').map((key) => [key, value[key] ?? null])) : value);
const body = () => (flags['body-file'] ? readFileSync(flags['body-file'] === '-' ? 0 : flags['body-file'], 'utf8') : flags.body);
const [group, action, target] = rest;
try {
  if (group === 'auth') print('github.com\n  ✓ Logged in to github.com account MusseJusse (keyring)');
  else if (group === 'repo') print(pick({ nameWithOwner: 'MusseJusse/atlas', url: 'https://github.com/MusseJusse/atlas', defaultBranchRef: { name: 'main' }, squashMergeAllowed: true, mergeCommitAllowed: true, rebaseMergeAllowed: true, visibility: 'PUBLIC' }));
  else if (group === 'run') print(flags.json ? [] : 'check  completed  success');
  else if (group === 'api') {
    const path = action.replace(/^\//, '');
    if (path.startsWith('rate_limit')) print({ resources: { graphql: { limit: 5000, remaining: 4900, reset: 0 }, core: { limit: 5000, remaining: 4900 } } });
    else if (/pulls$/.test(path) && flags.title) print({ html_url: create({ ...flags, body: flags.body?.startsWith('@') ? readFileSync(flags.body.slice(1), 'utf8') : flags.body }).pr.url });
    else if (/pulls\/\d+$/.test(path)) { const pr = view(find(load(), path.split('/').at(-1))); print({ ...pr, state: pr.state.toLowerCase(), html_url: pr.url, head: { sha: pr.headRefOid, ref: pr.headRefName }, base: { ref: 'main' }, draft: pr.isDraft, merged: pr.state === 'MERGED' }); }
    else if (/check-runs/.test(path)) { const pr = load().prs.at(-1); const pending = pr?.checks === 'pending'; print({ total_count: 1, check_runs: [{ name: 'check', status: pending ? 'in_progress' : 'completed', conclusion: pending ? null : 'success' }] }); }
    else print([]);
  } else if (group !== 'pr') throw new Error(`unknown command "${argv.join(' ')}"`);
  else if (action === 'list') {
    const wanted = (flags.state ?? 'open').toUpperCase();
    const rows = load().prs.filter((pr) => (wanted === 'ALL' || pr.state === wanted) && (!flags.head || pr.headRefName === flags.head)).map(view).reverse();
    print(flags.json ? rows.map(pick) : rows.map((pr) => `${pr.number}\t${pr.title}\t${pr.headRefName}\t${pr.state}`).join('\n'));
  } else if (action === 'create') {
    const result = create({ ...flags, body: body(), head: (flags.head ?? branch()).replace(/^.*:/, '') });
    if (result.existed) throw new Error(`a pull request for branch "${result.pr.headRefName}" already exists:\n${result.pr.url}`);
    print(result.pr.url);
  } else if (action === 'edit') print(update(target ?? branch(), { ...(flags.title && { title: flags.title }), ...(body() !== undefined && { body: body() }) }).url);
  else if (action === 'merge') { const pr = merge(target ?? branch(), flags.squash ? 'squash' : flags.rebase ? 'rebase' : 'merge'); print(`✓ Squashed and merged pull request #${pr.number}`); }
  else if (action === 'close' || action === 'reopen' || action === 'ready') print(update(target ?? branch(), action === 'ready' ? { isDraft: false } : { state: action === 'close' ? 'CLOSED' : 'OPEN' }).url);
  else if (action === 'comment') { log({ op: 'comment', body: body() }); print(`${find(load(), target ?? branch())?.url}#issuecomment-1`); }
  else {
    const pr = find(load(), target ?? branch());
    if (!pr) throw new Error(`no pull requests found for branch "${target ?? branch()}"`);
    const full = view(pr);
    if (action === 'view') print(flags.json ? pick(full) : `title:\t${pr.title}\nstate:\t${pr.state}\nurl:\t${pr.url}\n--\n${pr.body}`);
    else if (action === 'checks') { print(flags.json ? [{ name: 'check', state: pr.checks === 'pending' ? 'PENDING' : 'SUCCESS', bucket: pr.checks === 'pending' ? 'pending' : 'pass' }] : `check\t${pr.checks === 'pending' ? 'pending' : 'pass'}\t40s`); if (pr.checks === 'pending') process.exitCode = 8; }
    else if (action === 'diff') print(git('diff', ...(flags['name-only'] ? ['--name-only'] : []), `refs/heads/main...${full.headRefOid}`));
    else throw new Error(`unknown command "${argv.join(' ')}"`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
