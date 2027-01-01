import { expect, it, vi } from 'vitest';
import { advantage, choices, nearestEffort, pairHref, readPair, variants } from './comparison';
import { searchRank } from './model-presentation';

// Fixed rows, so a benchmark sync cannot change which efforts are measured.
vi.mock('virtual:benchmarks', () => {
  const orders: Record<string, number> = { low: 20, medium: 30, high: 40, xhigh: 50, max: 60 };
  const rows = (family: string, name: string, labName: string, measured: string[], unmeasured: string[] = []) =>
    [...measured, ...unmeasured].map((effort) => ({
      id: `${family}-${effort}`, family, name, labName, released: '2026-01-01', effort, effortOrder: orders[effort],
      intelligence: measured.includes(effort) ? 50 : null,
    }));
  return { default: { models: [
    ...rows('gpt-6-3-astra', 'GPT-6.3 Astra', 'OpenAI', ['low', 'medium', 'high', 'max']),
    ...rows('claude-fable-5-2', 'Claude Fable 5.2', 'Anthropic', ['high']),
    ...rows('claude-opus-5-5', 'Claude Opus 5.5', 'Anthropic', ['max']),
    ...rows('gemini-4-neon', 'Gemini 4 Neon', 'Google', ['low', 'xhigh']),
    ...rows('kimi-k3-1-pro', 'Kimi K3.1 Pro', 'Kimi', ['max'], ['high']),
    ...rows('gpt-6-luna', 'GPT-6 Luna', 'OpenAI', ['max']),
    ...rows('speed-only', 'Speed only', 'Test', [], ['high']),
  ] } };
});

const text = (...[metric, left, right]: [Parameters<typeof advantage>[0], number, number]) => {
  const result = advantage(metric, [left, right]);
  return result.kind === 'lead' ? [result.side, result.text] : result.kind;
};
const read = (left = '', right = '') => readPair({ left, right }).map((model) => model.id);

it('reports savings against the larger value and score differences in points', () => {
  expect(text('tokens', 2000, 500)).toEqual([1, '75% fewer']);
  expect(text('cost', 0, 2)).toEqual([0, '100% less']);
  expect(text('cost', 1.95, 9.08)).toEqual([0, '79% less']);
  expect(text('intelligence', 55.0, 56.25)).toEqual([1, '1.3 pts higher']);
});

it('does not round a small gap to zero or a near-total saving to 100%', () => {
  expect(advantage('cost', [0.6613, 0.6617])).toMatchObject({ gap: 'under $0.001' });
  expect(advantage('cost', [9.0784, 1.951])).toMatchObject({ gap: '$7.13' });
  expect(text('cost', 0.01, 10)).toEqual([0, '>99% less']);
});

it('has no leader without two distinguishable measurements', () => {
  expect(advantage('cost', [null, 0])).toEqual({ kind: 'unknown' });
  expect(text('time', 50.01, 50.02)).toBe('equal');
  expect(text('intelligence', 61.01, 61.04)).toBe('equal');
});

it('offers only measured families and picks the nearest measured effort', () => {
  expect(choices.some((model) => model.family === 'speed-only')).toBe(false);
  const neon = choices.find((model) => model.family === 'gemini-4-neon')!;
  expect(nearestEffort(variants(neon), 60)?.effort).toBe('xhigh');
});

it('matches search queries even without punctuation', () => {
  const opus = choices.find((model) => model.family === 'claude-opus-5-5')!;
  for (const query of ['opus5.5', 'opus55', 'anthropic']) expect(searchRank(opus, query)).not.toBeNull();
  expect(searchRank(opus, 'openai')).toBeNull();
});

it('round-trips a pair, including two efforts of one model', () => {
  const pair = readPair({ left: 'gpt-6-3-astra-medium', right: 'gpt-6-3-astra-max' });
  expect(pair.map((model) => model.effort)).toEqual(['medium', 'max']);
  expect(pairHref(pair)).toBe('?page=compare&left=gpt-6-3-astra-medium&right=gpt-6-3-astra-max');
});

it('replaces unmeasured, unknown, missing and repeated sides', () => {
  expect(read()).toEqual(['gpt-6-3-astra-high', 'claude-fable-5-2-high']);
  expect(read('kimi-k3-1-pro-high', 'gemini-4-neon')).toEqual(['kimi-k3-1-pro-max', 'gemini-4-neon-xhigh']);
  expect(read('', 'gpt-6-3-astra-low')).toEqual(['claude-fable-5-2-high', 'gpt-6-3-astra-low']);
  expect(read('retired', 'gpt-6-luna-max')).toEqual(['gpt-6-3-astra-high', 'gpt-6-luna-max']);
  expect(read('gpt-6-3-astra-high', 'gpt-6-3-astra-high')).toEqual(['gpt-6-3-astra-high', 'claude-fable-5-2-high']);
});
