import { expect, it } from 'vitest';
import { advantage, choices, chooseEffort, costGap, matchesSearch, readPair, variants, writePairUrl } from './comparison';

it('reports savings against the larger value, speedup against the slower model, and score differences in points', () => {
  expect(advantage('tokens', 2000, 500)).toEqual({ winner: 1, text: '75% fewer' });
  expect(advantage('tokens', 2000, 1500)).toEqual({ winner: 1, text: '25% fewer' });
  expect(advantage('cost', 0, 2)).toEqual({ winner: 0, text: '100% less' });
  expect(advantage('cost', 1.95, 9.08)).toEqual({ winner: 0, text: '79% less' });
  expect(advantage('cost', 1.95, 3.74)).toEqual({ winner: 0, text: '48% less' });
  expect(advantage('speed', 150, 50)).toEqual({ winner: 0, text: '200% faster' });
  expect(advantage('speed', 106.3, 56.9)).toEqual({ winner: 0, text: '87% faster' });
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
  expect(advantage('speed', 50.01, 50.02)).toEqual({ winner: null, text: 'Equal' });
  expect(advantage('intelligence', 61.01, 61.04)).toEqual({ winner: null, text: 'Equal' });
});

it('excludes speed-only families and falls back to the nearest measured effort', () => {
  expect(choices.every((model) => variants(model).every((row) => row.intelligence !== null))).toBe(true);
  expect(choices.some((model) => model.family === 'claude-opus-4-6')).toBe(false);

  const opus5 = choices.find((model) => model.family === 'claude-opus-5')!;
  expect(chooseEffort(opus5, 'high').effort).toBe('max');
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
  const pair = readPair('?page=compare&left=gpt-5-6-luna-max&right=gpt-6-luna-max');
  expect(pair.map((model) => [model.family, model.effort])).toEqual([
    ['gpt-5-6-luna', 'max'],
    ['gpt-6-luna', 'max'],
  ]);
  expect(writePairUrl('https://atlas.example/?page=compare&left=gpt-5-6-luna&right=gpt-6-luna', pair).search).toBe(
    '?page=compare&left=gpt-5-6-luna-max&right=gpt-6-luna-max',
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
  expect(readPair('?page=compare&left=gpt-5-6-luna-high&right=gpt-6-luna').map((m) => [m.family, m.effort])).toEqual([
    ['gpt-5-6-luna', 'max'],
    ['gpt-6-luna', 'max'],
  ]);
  expect(readPair('?page=compare&right=gpt-6-3-astra-low').map((m) => [m.family, m.effort])).toEqual([
    ['claude-fable-5-2', 'high'],
    ['gpt-6-3-astra', 'low'],
  ]);
});
