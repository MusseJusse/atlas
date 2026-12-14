import { expect, it } from 'vitest';
import { advantage, readPair, writePairUrl } from './comparison';

it('reports savings against the larger value and speed gains against the slower model', () => {
  expect(advantage('tokens', 2000, 500)).toEqual({ winner: 1, text: '75% fewer' });
  expect(advantage('cost', 0, 2)).toEqual({ winner: 0, text: '100% less' });
  expect(advantage('speed', 150, 50)).toEqual({ winner: 0, text: '200% faster' });
  expect(advantage('intelligence', 55, 56.25)).toEqual({ winner: 1, text: '1.25 pts' });
});

it('does not pick a winner without two distinguishable measurements', () => {
  expect(advantage('cost', null, 0)).toEqual({ winner: null, text: '' });
  expect(advantage('speed', 50.01, 50.02)).toEqual({ winner: null, text: 'Equal' });
});

it('serializes family and reasoning effort explicitly even when a variant id matches its family', () => {
  const pair = readPair('?page=compare&left=gpt-5-6-luna&leftEffort=max&right=gpt-6-luna&rightEffort=max');
  expect(pair.map((model) => [model.family, model.effort])).toEqual([
    ['gpt-5-6-luna', 'max'],
    ['gpt-6-luna', 'max'],
  ]);
  expect(writePairUrl('https://atlas.example/?page=compare&left=gpt-5-6-luna&right=gpt-6-luna', pair).search).toBe(
    '?page=compare&left=gpt-5-6-luna&leftEffort=max&right=gpt-6-luna&rightEffort=max',
  );
});

it('supports legacy variant ids, family-only params, and explicit effort overrides', () => {
  expect(readPair('?page=compare&left=gpt-6-3-astra-medium&right=gemini-4-neon').map((m) => [m.family, m.effort])).toEqual([
    ['gpt-6-3-astra', 'medium'],
    ['gemini-4-neon', 'xhigh'],
  ]);
  expect(readPair('?page=compare&left=gpt-5-6-luna&right=gpt-6-luna').map((m) => [m.family, m.effort])).toEqual([
    ['gpt-5-6-luna', 'max'],
    ['gpt-6-luna', 'max'],
  ]);
  expect(readPair('?page=compare&left=nova-2-0-pro-preview&right=gemini-4-neon&rightEffort=high').map((m) => [m.family, m.effort])).toEqual([
    ['nova-2-0-pro-preview', 'none'],
    ['gemini-4-neon', 'high'],
  ]);
  expect(readPair('?page=compare&left=gpt-6-3-astra-medium&leftEffort=low&right=gpt-6-luna&rightEffort=none').map((m) => [m.family, m.effort])).toEqual([
    ['gpt-6-3-astra', 'low'],
    ['gpt-6-luna', 'none'],
  ]);
  expect(readPair('?page=compare&right=gpt-6-3-astra&rightEffort=low').map((m) => [m.family, m.effort])).toEqual([
    ['claude-fable-5-2', 'high'],
    ['gpt-6-3-astra', 'low'],
  ]);
});
