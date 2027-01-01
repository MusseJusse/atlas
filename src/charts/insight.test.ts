import { expect, it } from 'vitest';
import { models, type Model } from '../models';
import { modelInsight, touchInsight } from './insight';

const row = (name: string, intelligence: number | null, cost: number | null, effort = 'high'): Model =>
  ({ ...models[0]!, id: `${name}-${effort}`, family: name, name, effort, effortLabel: effort, intelligence, cost, taskPricing: undefined });
const opus = row('Claude Opus', 60, 2);

it.each<[model: Model, others: Model[], sentence: string | null]>([
  [opus, [row('Mid', 57, 1)], 'Highest score — 3.0 points ahead of Mid at 2× the cost.'],
  [row('Twin', 60, 1), [opus], 'Tied for highest score with Opus, at 50% lower cost.'],
  [row('Mid', 57, 3), [opus], 'Opus scores 3.0 points higher at 33% lower cost.'],
  [row('Mid', 57, 1.5), [opus, row('Low', 40, 1)], '3.0 points behind Opus at 25% lower cost.'],
  [row('Low', 40, 0.5), [opus], 'Lowest cost in this view — 20.0 points behind Opus.'],
  [row('Paid', 40, 1), [opus, row('Free', 40, 0)], 'Matches Free on score at $1.00 vs $0.00.'],
  [row('Claude Opus', 50, 1, 'low'), [opus, row('Low', 40, 0.5)], '10.0 points behind high effort at 50% lower cost.'],
  [opus, [], 'Only visible model in this view.'],
  [row('Unscored', null, 1), [opus], 'Ranks #1 of 2 in this view.'],
  [row('Unmeasured', 40, null), [opus], null],
])('places %o among the visible rows', (model, others, sentence) => {
  expect(modelInsight(model, [model, ...others], 'cost')).toBe(sentence);
});

it('never claims the top score when a model without a cost beats it', () => {
  const mid = row('Mid', 57, 1);
  expect(modelInsight(mid, [mid, row('Low', 40, 2), row('Unpriced', 60, null)], 'intelligence')).toBe('Ranks #2 of 3 in this view.');
});

it('shortens the comparison for the phone dock', () => {
  const mid = row('Mid', 57, 1.5);
  expect(touchInsight(mid, [opus, mid], 'cost')).toEqual({ peer: 'Opus', score: '−3.0 pts', resource: { text: '−25% cost', tone: 'better' } });
  expect(touchInsight(opus, [opus], 'cost')).toBeNull();
});
