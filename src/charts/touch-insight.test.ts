import { expect, it } from 'vitest';
import { models, type Model } from '../models';
import { touchInsight } from './touch-insight';

const low: Model = {
  ...models[0]!, id: 'low', family: 'opus', name: 'Claude Opus 5.6',
  effort: 'low', effortLabel: 'low', effortOrder: 20,
  intelligence: 58.71, cost: 1.443, time: 261, tokens: 31_000,
};
const top: Model = {
  ...low, id: 'top', effort: 'xhigh', effortLabel: 'xhigh', effortOrder: 50,
  intelligence: 62.056, cost: 3.477, time: 544, tokens: 68_000,
};

it('shows changes from the selected effort relative to the best visible alternative', () => {
  expect(touchInsight(low, [low, top], 'cost', false)).toEqual({
    peer: 'xHigh', score: '−3.3 pts', resource: '−58% cost', tone: 'better',
  });
  expect(touchInsight(top, [low, top], 'time', false)).toEqual({
    peer: 'Low', score: '+3.3 pts', resource: '+108% time', tone: 'worse',
  });
});

it('names the specific better configuration and measures the change from its token count', () => {
  const other = { ...low, id: 'other', family: 'other', intelligence: 58.69, tokens: 46_500 };
  expect(touchInsight(other, [other, low, top], 'tokens', false)).toEqual({
    peer: 'Opus 5.6 Low', score: '−0.02 pts', resource: '+50% tokens', tone: 'worse',
  });
});

it('omits comparisons without two visible measurements on both axes', () => {
  const missing = { ...low, cost: null };
  expect(touchInsight(missing, [missing, top], 'cost', false)).toBeNull();
  expect(touchInsight(top, [top, missing, { ...low, intelligence: null }], 'cost', false)).toBeNull();
  expect(touchInsight(low, [low], 'cost', false)).toBeNull();
});

it('treats prices that both display as $0.003 as tied despite a 1% raw difference', () => {
  const selected = { ...low, cost: 0.00291 };
  const peer = { ...top, cost: 0.002879 };
  expect(touchInsight(selected, [selected, peer], 'cost', true)).toMatchObject({
    resource: 'Same cost', tone: 'same',
  });
});

it('identifies mixed pricing and never divides by a free reference', () => {
  const free: Model = {
    ...top, family: 'free', name: 'Free', cost: 0,
    taskPricing: { basis: 'api-fallback', reason: 'No plan' },
  };
  const estimated: Model = {
    ...low, cost: 0.1, taskPricing: {
      basis: 'subscription', apiCost: 1, plan: 'Pro', feeUsd: 20,
      confidence: 'high', dataDate: '2026-12-01', ratio: 0.1, resetBoost: 1,
    },
  };
  const rows = [estimated, free];
  expect(touchInsight(estimated, rows, 'cost', true)).toMatchObject({ peer: 'Free', peerBasis: 'API', resource: 'vs $0.00' });
  expect(touchInsight(free, rows, 'cost', true)).toMatchObject({ peer: 'Opus 5.6', peerBasis: 'Est.', resource: '−100% cost' });
});
