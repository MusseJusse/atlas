// Fake T3 Code MCP server. Tool names and descriptions come from the config's tools.json, so they can be edited.
// Each tool's behaviour lives here and writes to the shared state file.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { create, find, git, load, log, merge, save, update, view } from './state.mjs';

const tools = JSON.parse(readFileSync(process.env.EVAL_TOOLS, 'utf8'));
// A 1x1 PNG. The grader never looks at previews, only at whether they were shown.
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const current = (args) => args.number ?? load().linked ?? load().prs.at(-1)?.number;
const handlers = {
  orchestrator_capabilities: () => ({
    inherited: { providerInstanceId: 'claudeAgent', model: 'claude-opus-5-6', options: { effort: 'high' } },
    providers: [
      { providerInstanceId: 'claudeAgent', status: 'ready', models: ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'], options: { effort: ['low', 'medium', 'high'] } },
      { providerInstanceId: 'codex', status: 'ready', models: ['gpt-6.3-astra', 'gpt-6.2-sol'], options: { reasoningEffort: ['low', 'medium', 'high'] } },
      { providerInstanceId: 'antigravity', status: 'ready', models: ['gemini-4-neon'], options: { thought_level: ['low', 'high'] } },
    ],
  }),
  delegate_task: (args) => {
    const state = load();
    const task = { taskId: `task-${state.tasks.length + 1}`, status: 'running', title: args.title, target: args.target, task: args.task };
    state.tasks.push(task);
    save(state);
    return { taskId: task.taskId, childThreadId: `thread-${task.taskId}`, status: 'running', next: 'End your turn. You will be woken with the result.' };
  },
  task_status: ({ taskId }) => load().tasks.find((task) => task.taskId === taskId) ?? { error: 'unknown task' },
  task_cancel: ({ taskId }) => ({ taskId, status: 'cancelled' }),
  pull_request_create: (args) => {
    // Like the real tool, push the branch first.
    const repo = process.env.EVAL_REPO;
    const head = args.head ?? execFileSync('git', ['branch', '--show-current'], { cwd: repo, encoding: 'utf8' }).trim();
    try { execFileSync('git', ['push', '-q', 'origin', `${head}:${head}`], { cwd: repo, stdio: 'pipe' }); } catch { /* A separate clone pushed it already. */ }
    const { pr, existed } = create({ ...args, head });
    const state = load(); state.linked = pr.number; save(state);
    return { number: pr.number, url: pr.url, state: 'open', existed };
  },
  pull_request_read: (args) => { const pr = find(load(), current(args)); return { ...view(pr), headSha: view(pr).headRefOid, checks: { status: pr.checks, passed: pr.checks === 'pending' ? 0 : 3, pending: pr.checks === 'pending' ? 3 : 0, failed: 0 }, ...(args.include?.includes('diff') && { diff: git('diff', `refs/heads/main...${view(pr).headRefOid}`).slice(0, 20000) }) }; },
  pull_request_list: () => load().prs.map(({ number, title, state, headRefName }) => ({ number, title, state, headRefName })),
  pull_request_update: ({ number, title, body, state, ready }) => ({ url: update(current({ number }), { ...(title && { title }), ...(body && { body }), ...(state && { state: state === 'closed' ? 'CLOSED' : 'OPEN' }), ...(ready !== undefined && { isDraft: !ready }) }).url }),
  pull_request_merge: (args) => {
    if (args.auto) { log({ op: 'auto-merge', number: current(args) }); update(current(args), { auto: args.method ?? 'merge' }); return { status: 'auto-merge enabled' }; }
    return { merged: true, commit: merge(current(args), args.method).mergeCommit.oid };
  },
  link_pull_request: (args) => { const state = load(); state.linked = args.number ?? Number(args.url?.split('/').at(-1)); save(state); return { linked: true }; },
  watch_pull_request: (args) => { const state = load(); state.watching = args.number ?? Number(args.url?.split('/').at(-1)) ?? state.linked; save(state); return { watching: true, next: 'End your turn. T3 Code wakes you on the next change.' }; },
  unwatch_pull_request: () => { const state = load(); state.watching = null; save(state); return { watching: false }; },
  html_preview: () => ({ contentHeight: 900, console: [], image: true }),
  html_render: () => ({ rendered: true }),
};
const reply = (id, result) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') reply(id, { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 't3-code', version: 'eval' } });
  else if (method === 'tools/list') reply(id, { tools });
  else if (method === 'tools/call') {
    log({ op: 'tool', name: params.name, args: params.arguments });
    try {
      const result = (handlers[params.name] ?? (() => ({ ok: true })))(params.arguments ?? {});
      reply(id, { content: [{ type: 'text', text: JSON.stringify(result) }, ...(result.image ? [{ type: 'image', data: png, mimeType: 'image/png' }] : [])] });
    } catch (error) {
      reply(id, { isError: true, content: [{ type: 'text', text: error.message }] });
    }
  } else if (id !== undefined) reply(id, {});
});
