import { expect, it, vi } from 'vitest';
import { advantage, choices, chooseEffort, costGap, readPair, writePairUrl } from './comparison';
import { matchesSearch } from './model-presentation';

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

it('reports savings against the larger value and score differences in points', () => {
  expect(advantage('tokens', 2000, 500)).toEqual({ winner: 1, text: '75% fewer' });
  expect(advantage('tokens', 2000, 1500)).toEqual({ winner: 1, text: '25% fewer' });
  expect(advantage('cost', 0, 2)).toEqual({ winner: 0, text: '100% less' });
  expect(advantage('cost', 1.95, 9.08)).toEqual({ winner: 0, text: '79% less' });
  expect(advantage('cost', 1.95, 3.74)).toEqual({ winner: 0, text: '48% less' });
  expect(advantage('time', 246, 920)).toEqual({ winner: 0, text: '73% less' });
  expect(advantage('time', 246, 350)).toEqual({ winner: 0, text: '30% less' });
  expect(advantage('intelligence', 55.0, 56.25)).toEqual({ winner: 1, text: '1.3 pts higher' });
});

it('does not round a nonzero price difference to zero or a near-total saving to 100%', () => {
  expect(costGap(0.6613, 0.6617)).toBe('under $0.001');
  expect(costGap(9.0784, 1.951)).toBe('$7.13');
  expect(advantage('cost', 0.01, 10)).toEqual({ winner: 0, text: '>99% less' });
});

it('does not pick a winner without two distinguishable measurements', () => {
  expect(advantage('cost', null, 0)).toEqual({ winner: null, text: '' });
  expect(advantage('time', 50.01, 50.02)).toEqual({ winner: null, text: 'Equal' });
  expect(advantage('intelligence', 61.01, 61.04)).toEqual({ winner: null, text: 'Equal' });
});

it('excludes speed-only families and falls back to the nearest measured effort', () => {
  expect(choices.some((model) => model.family === 'speed-only')).toBe(false);

  const kimi = choices.find((model) => model.family === 'kimi-k3-1-pro')!;
  expect(chooseEffort(kimi, 'high').effort).toBe('max');
  const neon = choices.find((model) => model.family === 'gemini-4-neon')!;
  expect(chooseEffort(neon, 'max').effort).toBe('xhigh');
});

it('matches search queries even without punctuation', () => {
  const astra = choices.find((model) => model.family === 'gpt-6-3-astra')!;
  const opus = choices.find((model) => model.family === 'claude-opus-5-5')!;
  expect(matchesSearch(astra, 'gpt63')).toBe(true);
  expect(matchesSearch(opus, 'opus5.5')).toBe(true);
  expect(matchesSearch(opus, 'anthropic')).toBe(true);
  expect(matchesSearch(opus, 'openai')).toBe(false);
});

it('always includes the reasoning effort suffix and allows comparing one family across two efforts', () => {
  const pair = readPair('?page=compare&left=kimi-k3-1-pro-max&right=gpt-6-luna-max');
  expect(pair.map((model) => [model.family, model.effort])).toEqual([
    ['kimi-k3-1-pro', 'max'],
    ['gpt-6-luna', 'max'],
  ]);
  expect(writePairUrl('https://atlas.example/?page=compare&left=kimi-k3-1-pro&right=gpt-6-luna', pair).search).toBe(
    '?page=compare&left=kimi-k3-1-pro-max&right=gpt-6-luna-max',
  );

  const sameModel = readPair('?page=compare&left=gpt-6-3-astra-medium&right=gpt-6-3-astra-max');
  expect(sameModel.map((model) => [model.family, model.effort])).toEqual([
    ['gpt-6-3-astra', 'medium'],
    ['gpt-6-3-astra', 'max'],
  ]);
});

it('supports legacy variant ids, unmeasured effort fallbacks, and single-side params', () => {
  expect(readPair('?page=compare&left=gpt-6-3-astra-medium&right=gemini-4-neon').map((m) => [m.family, m.effort])).toEqual([
    ['gpt-6-3-astra', 'medium'],
    ['gemini-4-neon', 'xhigh'],
  ]);
  expect(readPair('?page=compare&left=kimi-k3-1-pro-high&right=gpt-6-luna').map((m) => [m.family, m.effort])).toEqual([
    ['kimi-k3-1-pro', 'max'],
    ['gpt-6-luna', 'max'],
  ]);
  expect(readPair('?page=compare&right=gpt-6-3-astra-low').map((m) => [m.family, m.effort])).toEqual([
    ['claude-fable-5-2', 'high'],
    ['gpt-6-3-astra', 'low'],
  ]);
});

it('restores saved compare pairs, lets URL params override them, and degrades stale saved IDs gracefully', () => {
  const saved = { left: 'kimi-k3-1-pro-max', right: 'gpt-6-luna-max' };

  // Clean Compare URLs (with or without unrelated params) restore the saved pair.
  expect(readPair('?page=compare', saved).map((m) => [m.family, m.effort])).toEqual([
    ['kimi-k3-1-pro', 'max'],
    ['gpt-6-luna', 'max'],
  ]);
  expect(readPair('?page=compare&utm_source=nav', saved).map((m) => [m.family, m.effort])).toEqual([
    ['kimi-k3-1-pro', 'max'],
    ['gpt-6-luna', 'max'],
  ]);

  // Same-family effort pairs restore cleanly too.
  expect(
    readPair('?page=compare', { left: 'gpt-6-3-astra-medium', right: 'gpt-6-3-astra-max' }).map((m) => [m.family, m.effort]),
  ).toEqual([
    ['gpt-6-3-astra', 'medium'],
    ['gpt-6-3-astra', 'max'],
  ]);

  // Explicit URL query params always override saved preferences (both two-sided and single-sided).
  expect(
    readPair('?page=compare&left=gemini-4-neon-low&right=claude-opus-5-5-max', saved).map((m) => [m.family, m.effort]),
  ).toEqual([
    ['gemini-4-neon', 'low'],
    ['claude-opus-5-5', 'max'],
  ]);
  expect(readPair('?page=compare&right=gpt-6-3-astra-low', saved).map((m) => [m.family, m.effort])).toEqual([
    ['claude-fable-5-2', 'high'],
    ['gpt-6-3-astra', 'low'],
  ]);
  expect(readPair('?page=compare&left=stale-url&right=stale-url', saved).map((m) => [m.family, m.effort])).toEqual([
    ['gpt-6-3-astra', 'high'],
    ['claude-fable-5-2', 'high'],
  ]);

  // Stale saved IDs degrade gracefully on one side, both sides, or corrupted identical variants.
  expect(readPair('?page=compare', { left: 'retired-model-high', right: 'gpt-6-luna-max' }).map((m) => [m.family, m.effort])).toEqual([
    ['gpt-6-3-astra', 'high'],
    ['gpt-6-luna', 'max'],
  ]);
  expect(readPair('?page=compare', { left: 'retired-model-high', right: 'gpt-6-3-astra-medium' }).map((m) => [m.family, m.effort])).toEqual([
    ['claude-fable-5-2', 'high'],
    ['gpt-6-3-astra', 'medium'],
  ]);
  expect(readPair('?page=compare', { left: 'retired-a', right: 'retired-b' }).map((m) => [m.family, m.effort])).toEqual([
    ['gpt-6-3-astra', 'high'],
    ['claude-fable-5-2', 'high'],
  ]);
  expect(readPair('?page=compare', { left: 'gpt-6-3-astra-high', right: 'gpt-6-3-astra-high' }).map((m) => [m.family, m.effort])).toEqual([
    ['gpt-6-3-astra', 'high'],
    ['claude-fable-5-2', 'high'],
  ]);
});
