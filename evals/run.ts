/**
 * Agent evals. Each run is a real `claude -p` session on your subscription, inside a private copy of the repo.
 *   node evals/run.ts --config baseline --n 3
 *   node evals/run.ts --config candidate --only pr-text,mock-gate --jobs 4
 */
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { createSandbox, here, prepare } from './sandbox.ts';
import { scenarios, type Check, type Run, type Scenario, type ToolCall } from './scenarios.ts';

const { values: args } = parseArgs({
  options: {
    config: { type: 'string', default: 'candidate' }, only: { type: 'string' }, n: { type: 'string', default: '1' },
    jobs: { type: 'string', default: '4' }, model: { type: 'string', default: 'claude-opus-5-6' }, effort: { type: 'string', default: 'low' },
    'max-usage': { type: 'string', default: '0.9' }, timeout: { type: 'string', default: '8' }, keep: { type: 'boolean', default: false }, label: { type: 'string' },
  },
});
const maxUsage = Number(args['max-usage']);
let usage = 0;
let weekly = 0;

/** Drive one session. `next` is asked for another user message whenever the agent goes idle. */
async function session(scenario: Scenario, id: string): Promise<Run & { usd: number; error?: string }> {
  const box = createSandbox(args.config, id);
  const first = scenario.setup?.(box);
  const started = Date.now();
  const child = spawn('claude', [
    '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
    '--model', args.model, '--effort', args.effort, '--setting-sources', 'project', '--strict-mcp-config',
    '--mcp-config', JSON.stringify(box.mcp), '--settings', JSON.stringify(box.settings), '--add-dir', box.root,
    '--permission-mode', 'acceptEdits', '--permission-prompts', 'none',
    '--append-system-prompt', readFileSync(join(box.configDir, 'system.md'), 'utf8'),
    // Tools a T3 thread would not reach for here, and ones that act outside the sandbox.
    '--disallowedTools', 'WebSearch,WebFetch,Artifact,ArtifactComments,ArtifactData,RemoteTrigger,CronCreate,PushNotification,DesignSync,SendMessage,ListAgents',
  ], { cwd: box.repo, env: box.env, stdio: ['pipe', 'pipe', 'pipe'] });
  const transcript = join(results, `${id}.jsonl`);
  const run: Run & { usd: number; error?: string } = { box, before: first, tools: [], outputs: [], replies: [], usd: 0, seconds: 0 };
  const send = (text: string) => child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`);
  const timer = setTimeout(() => { run.error = 'timeout'; child.kill(); }, Number(args.timeout) * 60_000);
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  let turn = 0;
  const commands = new Map<string, string>();
  send(scenario.prompt);
  for await (const line of createInterface({ input: child.stdout })) {
    appendFileSync(transcript, `${line}\n`);
    let event: any;
    try { event = JSON.parse(line); } catch { continue; }
    if (event.type === 'assistant' && !event.parent_tool_use_id)
      for (const block of event.message.content)
        if (block.type === 'tool_use') {
          run.tools.push({ name: block.name, input: block.input, turn } satisfies ToolCall);
          commands.set(block.id, block.input.command ?? '');
        }
    if (event.type === 'user' && Array.isArray(event.message?.content))
      for (const block of event.message.content)
        if (block.type === 'tool_result' && commands.get(block.tool_use_id))
          run.outputs.push({ command: commands.get(block.tool_use_id)!, output: typeof block.content === 'string' ? block.content : JSON.stringify(block.content) });
    if (event.type === 'rate_limit_event') {
      usage = event.rate_limit_info?.unifiedWindows?.five_hour?.utilization ?? usage;
      weekly = event.rate_limit_info?.unifiedWindows?.seven_day?.utilization ?? weekly;
      if (event.rate_limit_info?.status === 'rejected') run.error = 'rate limited';
    }
    if (event.type === 'result') {
      run.usd = event.total_cost_usd ?? run.usd;
      run.replies.push(event.result ?? '');
      if (event.is_error) run.error = event.result ?? event.subtype;
      const message = run.error ? null : scenario.next?.(run, turn) ?? null;
      turn += 1;
      if (message && turn < 8) send(message);
      else child.stdin.end();
    }
  }
  clearTimeout(timer);
  run.seconds = Math.round((Date.now() - started) / 1000);
  if (!run.replies.length) run.error ??= stderr.slice(-300) || 'no reply';
  return run;
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const results = join(here, 'results', `${stamp}-${args.label ?? args.config}`);
mkdirSync(results, { recursive: true });
await prepare();

const only = args.only?.split(',');
const queue = Array.from({ length: Number(args.n) }, (_, i) => scenarios.filter((s) => (only ? only.includes(s.id) : s.id !== 'env-check')).map((s) => ({ scenario: s, i }))).flat();
type Row = { scenario: string; run: string; checks: Check[]; usd: number; seconds: number; tools: number; error?: string };
const rows: Row[] = [];
async function worker() {
  for (let job = queue.shift(); job; job = queue.shift()) {
    const id = `${job.scenario.id}-${args.label ?? args.config}-${stamp.slice(11)}-${job.i}`;
    if (usage >= maxUsage) { console.log(`skip ${id}: 5-hour window at ${Math.round(usage * 100)}%`); continue; }
    try {
      const run = await session(job.scenario, id);
      const checks = run.error ? [] : await job.scenario.grade(run);
      const row: Row = { scenario: job.scenario.id, run: id, checks, usd: run.usd, seconds: run.seconds, tools: run.tools.length, ...(run.error && { error: run.error }) };
      rows.push(row);
      writeFileSync(join(results, `${id}.json`), JSON.stringify({ ...row, replies: run.replies, state: run.box.state() }, null, 2));
      const failed = checks.filter((check) => !check.pass);
      console.log(`${run.error ? 'ERROR' : failed.length ? 'FAIL ' : 'PASS '} ${id}  ${checks.length - failed.length}/${checks.length}  $${run.usd.toFixed(2)} ${run.seconds}s  5h ${Math.round(usage * 100)}% week ${Math.round(weekly * 100)}%${run.error ? `\n      ${run.error}` : ''}`);
      for (const check of failed) console.log(`      ✗ ${check.name}${check.note ? `: ${check.note}` : ''}`);
      if (!args.keep) rmSync(run.box.root, { recursive: true, force: true });
    } catch (error) {
      console.log(`ERROR ${id}\n      ${error instanceof Error ? error.stack : error}`);
    }
  }
}
await Promise.all(Array.from({ length: Number(args.jobs) }, worker));

console.log(`\n${args.config}  ${args.model} ${args.effort}  $${rows.reduce((sum, row) => sum + row.usd, 0).toFixed(2)}`);
const valid = rows.filter((row) => !row.error);
for (const { id } of scenarios) {
  const mine = valid.filter((row) => row.scenario === id);
  if (!mine.length) continue;
  const checks = mine.flatMap((row) => row.checks);
  console.log(`${id.padEnd(18)} clean runs ${mine.filter((row) => row.checks.every((check) => check.pass)).length}/${mine.length}   checks ${checks.filter((check) => check.pass).length}/${checks.length}`);
}
writeFileSync(join(results, 'summary.json'), JSON.stringify({ args, usage, weekly, rows }, null, 2));
