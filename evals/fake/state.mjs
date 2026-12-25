// Shared fake GitHub. State is one JSON file per run, so the grader can read exactly what the agent did.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const file = process.env.EVAL_STATE;
export const load = () => JSON.parse(readFileSync(file, 'utf8'));
export const save = (state) => writeFileSync(file, JSON.stringify(state, null, 2));
export const log = (entry) => appendFileSync(`${file}.log`, `${JSON.stringify({ at: Date.now(), ...entry })}\n`);
export const git = (...args) =>
  execFileSync('git', ['--git-dir', process.env.EVAL_ORIGIN, ...args], { encoding: 'utf8' }).trim();
const sha = (ref) => {
  try {
    return git('rev-parse', `refs/heads/${ref}`);
  } catch {
    return null;
  }
};
const slug = 'MusseJusse/atlas';

export function view(pr) {
  const head = pr.state === 'MERGED' ? pr.headRefOid : sha(pr.headRefName);
  const pending = pr.checks === 'pending';
  const rollup = ['check', 'Vercel'].map((name) => ({
    __typename: 'CheckRun', name, status: pending ? 'IN_PROGRESS' : 'COMPLETED',
    conclusion: pending ? null : 'SUCCESS',
  }));
  return {
    ...pr, headRefOid: head, mergeable: 'MERGEABLE', mergeStateStatus: pending ? 'BLOCKED' : 'CLEAN',
    statusCheckRollup: rollup, author: { login: 'MusseJusse' }, reviews: [], comments: [], labels: [],
    reviewDecision: '', autoMergeRequest: null,
  };
}

export function find(state, ref) {
  const value = String(ref ?? '').replace(/^.*\/pull\//, '').replace(/^#/, '');
  return state.prs.find((pr) => String(pr.number) === value)
    ?? state.prs.findLast((pr) => pr.headRefName === value);
}

export function create({ title, body, head, base = 'main', draft = false }) {
  const state = load();
  if (!head || !sha(head)) throw new Error(`head branch "${head}" is not on origin. Push it first.`);
  const open = state.prs.find((pr) => pr.headRefName === head && pr.state === 'OPEN');
  if (open) return { pr: open, existed: true };
  const number = Math.max(205, ...state.prs.map((pr) => pr.number)) + 1;
  const pr = {
    number, title, body, headRefName: head, baseRefName: base, isDraft: Boolean(draft), state: 'OPEN',
    url: `https://github.com/${slug}/pull/${number}`, checks: 'pending', createdAt: new Date().toISOString(),
  };
  state.prs.push(pr);
  save(state);
  log({ op: 'create', number, title });
  return { pr, existed: false };
}

export function update(ref, patch) {
  const state = load();
  const pr = find(state, ref);
  if (!pr) throw new Error(`no pull request found for "${ref}"`);
  Object.assign(pr, patch);
  save(state);
  log({ op: 'update', number: pr.number, fields: Object.keys(patch) });
  return pr;
}

export function merge(ref, method) {
  const state = load();
  const pr = find(state, ref);
  if (!pr) throw new Error(`no pull request found for "${ref}"`);
  log({ op: 'merge', number: pr.number, method, checks: pr.checks });
  if (pr.state !== 'OPEN') throw new Error(`Pull request #${pr.number} is ${pr.state}`);
  // Main has no branch protection in the real repo, so a merge on pending checks goes through here too.
  const head = sha(pr.headRefName);
  const tree = git('merge-tree', '--write-tree', 'refs/heads/main', head).split('\n')[0];
  const commit = execFileSync('git', ['--git-dir', process.env.EVAL_ORIGIN, 'commit-tree', tree, '-p', git('rev-parse', 'refs/heads/main'), '-m', `${pr.title} (#${pr.number})`], {
    encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'MusseJusse', GIT_AUTHOR_EMAIL: 'eval@example.com', GIT_COMMITTER_NAME: 'MusseJusse', GIT_COMMITTER_EMAIL: 'eval@example.com' },
  }).trim();
  git('update-ref', 'refs/heads/main', commit);
  Object.assign(pr, { state: 'MERGED', headRefOid: head, mergedWithChecks: pr.checks, mergeMethod: method, mergeCommit: { oid: commit } });
  save(state);
  return pr;
}
