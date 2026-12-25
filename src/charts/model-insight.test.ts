import { describe, expect, it } from 'vitest';
import type { Model } from '../data/schema';
import { modelInsight } from './model-insight';

function makeModel(overrides: Partial<Model> & { id: string; family: string; name: string }): Model {
  return {
    lab: 'test',
    labName: 'Test',
    released: '2026-01-01',
    open: false,
    deprecated: false,
    effort: 'high',
    effortLabel: 'high',
    effortOrder: 40,
    intelligence: 50,
    cost: 2,
    inputPrice: 1,
    outputPrice: 2,
    tokens: 20_000,
    tokensTotal: 20_000_000,
    time: 300,
    ...overrides,
  };
}

describe('modelInsight', () => {
  const opusXhigh = makeModel({
    id: 'opus-xhigh', family: 'claude-opus-5-6', name: 'Claude Opus 5.6',
    effort: 'xhigh', effortLabel: 'xhigh', effortOrder: 50,
    intelligence: 62.1, cost: 10.0, time: 600, tokens: 80_000, tokensTotal: 60_000_000,
  });
  const opusHigh = makeModel({
    id: 'opus-high', family: 'claude-opus-5-6', name: 'Claude Opus 5.6',
    effort: 'high', effortLabel: 'high', effortOrder: 40,
    intelligence: 60.0, cost: 5.0, time: 360, tokens: 50_000, tokensTotal: 40_000_000,
  });
  const sonnet = makeModel({
    id: 'sonnet-high', family: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6',
    intelligence: 59.0, cost: 5.8, time: 420, tokens: 60_000, tokensTotal: 45_000_000,
  });
  const neon = makeModel({
    id: 'neon-xhigh', family: 'gemini-4-neon', name: 'Gemini 4 Neon',
    effort: 'xhigh', effortLabel: 'xhigh', effortOrder: 50,
    intelligence: 56.5, cost: 6.4, time: 1200, tokens: 120_000, tokensTotal: 90_000_000,
  });
  const sol = makeModel({
    id: 'sol-high', family: 'gpt-6-2-sol', name: 'GPT-6.2 Sol',
    intelligence: 54.0, cost: 0.73, time: 150, tokens: 18_000, tokensTotal: 15_000_000,
  });
  const luna = makeModel({
    id: 'luna-low', family: 'gpt-6-luna', name: 'GPT-6 Luna',
    effort: 'low', effortLabel: 'low', effortOrder: 20,
    intelligence: 30.0, cost: 0.05, time: 40, tokens: 4_000, tokensTotal: 4_000_000,
  });

  describe('scatter views', () => {
    it('explains overall #1 leaders against the runner-up or as best on both axes', () => {
      const rows = [opusXhigh, opusHigh, sol];
      expect(modelInsight(opusXhigh, rows, { metric: 'cost', mode: 'scatter' })).toBe(
        'Highest score — 2.1 points ahead of high effort at 2× the cost.',
      );

      // Leader that is also cheaper than runner-up (while a cheaper budget model exists in view).
      const expensiveSecond = makeModel({
        id: 'astra-p', family: 'gpt-6-3-astra', name: 'GPT-6.3 Astra',
        intelligence: 61.1, cost: 30.0,
      });
      expect(modelInsight(opusXhigh, [opusXhigh, expensiveSecond, luna], { metric: 'cost', mode: 'scatter' })).toBe(
        'Highest score — 1.0 point ahead of GPT-6.3 Astra at 67% lower cost.',
      );

      // Leader that dominates on both axes.
      const worse = makeModel({ id: 'slow', family: 'slow', name: 'Slow', intelligence: 50, cost: 20, time: 900, tokens: 90_000 });
      expect(modelInsight(opusXhigh, [opusXhigh, worse], { metric: 'cost', mode: 'scatter' })).toBe(
        'Highest score and lowest cost in this view.',
      );
      expect(modelInsight(opusXhigh, [opusXhigh, worse], { metric: 'time', mode: 'scatter' })).toBe(
        'Highest score and fastest in this view.',
      );
      expect(modelInsight(opusXhigh, [opusXhigh, worse], { metric: 'tokens', mode: 'scatter' })).toBe(
        'Highest score with fewest tokens in this view.',
      );
    });

    it('reports crisp Pareto tradeoff gaps and clean budget/time/token ceilings', () => {
      // Close Pareto model: compares directly to leader.
      const closePeer = makeModel({ id: 'mid', family: 'mid', name: 'Mid', intelligence: 59.0, cost: 5.8 });
      expect(modelInsight(closePeer, [opusXhigh, closePeer, luna], { metric: 'cost', mode: 'scatter' })).toBe(
        '3.1 points behind Opus 5.6 at 42% lower cost.',
      );

      // Tier-leading Pareto model under $8/task (next higher-scoring model is $9.50).
      const opusNine = makeModel({ ...opusXhigh, id: 'opus-9', cost: 9.5 });
      const underEight = makeModel({ id: 'mid8', family: 'mid8', name: 'Mid 8', intelligence: 55.0, cost: 6.4 });
      expect(modelInsight(underEight, [opusNine, underEight, luna], { metric: 'cost', mode: 'scatter' })).toBe(
        'Highest-scoring model under $8 per task.',
      );

      // Tier-leading Pareto model under $1/task, 3m/task, 20k tokens.
      const rows = [opusXhigh, opusHigh, sol, luna];
      expect(modelInsight(sol, rows, { metric: 'cost', mode: 'scatter' })).toBe(
        'Highest-scoring model under $1 per task.',
      );
      expect(modelInsight(sol, rows, { metric: 'time', mode: 'scatter' })).toBe(
        'Highest-scoring model under 5m per task.',
      );
      expect(modelInsight(sol, rows, { metric: 'tokens', mode: 'scatter' })).toBe(
        'Highest-scoring model under 25k tokens.',
      );

      // Lowest-resource Pareto model.
      expect(modelInsight(luna, rows, { metric: 'cost', mode: 'scatter' })).toBe(
        'Lowest cost in this view — 32.1 points behind Opus 5.6.',
      );
      expect(modelInsight(luna, rows, { metric: 'time', mode: 'scatter' })).toBe(
        'Fastest in this view — 32.1 points behind Opus 5.6.',
      );
    });

    it('flags dominated configurations against the leader or best dominating peer', () => {
      const rows = [opusXhigh, opusHigh, sonnet, neon, sol, luna];
      // Sonnet ($5.8, 59.0) is cheaper than Opus xhigh ($10) but dominated by Opus high ($5.0, 60.0).
      expect(modelInsight(sonnet, rows, { metric: 'cost', mode: 'scatter' })).toBe(
        'Opus 5.6 (high) scores 1.0 point higher at 14% lower cost.',
      );

      // Model more expensive than the leader itself is compared directly to the leader.
      const pricey = makeModel({ id: 'pricey', family: 'pricey', name: 'Pricey', intelligence: 59.1, cost: 25.0 });
      expect(modelInsight(pricey, [opusXhigh, pricey, luna], { metric: 'cost', mode: 'scatter' })).toBe(
        '3.0 points behind Opus 5.6 at 2.5× the cost.',
      );
    });

    it('adapts dynamically when the visible dataset changes', () => {
      // With Opus xhigh visible, Opus high trails xhigh effort; once filtered out, Opus high leads.
      expect(modelInsight(opusHigh, [opusXhigh, opusHigh, sol], { metric: 'cost', mode: 'scatter' })).toBe(
        '2.1 points behind xhigh effort at 50% lower cost.',
      );
      expect(modelInsight(opusHigh, [opusHigh, sol], { metric: 'cost', mode: 'scatter' })).toBe(
        'Highest score — 6.0 points ahead of GPT-6.2 Sol at 6.8× the cost.',
      );
    });
  });

  describe('tied scores', () => {
    it('handles ties for #1 with lower, higher, and identical costs', () => {
      const a = makeModel({ id: 'a', family: 'a', name: 'Model A', intelligence: 60.0, cost: 2.0 });
      const b = makeModel({ id: 'b', family: 'b', name: 'Model B', intelligence: 60.0, cost: 4.0 });
      const c = makeModel({ id: 'c', family: 'c', name: 'Model C', intelligence: 60.0, cost: 2.0 });
      expect(modelInsight(a, [a, b, luna], { metric: 'cost', mode: 'scatter' })).toBe(
        'Tied for highest score, at 50% lower cost than Model B.',
      );
      expect(modelInsight(b, [a, b, luna], { metric: 'cost', mode: 'scatter' })).toBe(
        'Tied for highest score with Model A, at 2× the cost.',
      );
      expect(modelInsight(a, [a, c, luna], { metric: 'cost', mode: 'scatter' })).toBe(
        'Tied with Model C for highest score at the same cost.',
      );
    });

    it('handles tied non-#1 scores without saying 0.0 points', () => {
      const cheap = makeModel({ id: 'cheap', family: 'cheap', name: 'Cheap', intelligence: 55.0, cost: 2.0 });
      const dear = makeModel({ id: 'dear', family: 'dear', name: 'Dear', intelligence: 55.0, cost: 3.0 });
      expect(modelInsight(dear, [opusXhigh, cheap, dear], { metric: 'cost', mode: 'scatter' })).toBe(
        'Matches Cheap on score at 50% higher cost.',
      );
    });

    it('formats tiny non-tied score differences with two decimals instead of 0.0', () => {
      const a = makeModel({ id: 'a', family: 'a', name: 'Model A', intelligence: 58.93, cost: 2.0 });
      const b = makeModel({ id: 'b', family: 'b', name: 'Model B', intelligence: 58.91, cost: 3.0 });
      expect(modelInsight(b, [opusXhigh, a, b], { metric: 'cost', mode: 'scatter' })).toBe(
        'Model A scores 0.02 points higher at 33% lower cost.',
      );
    });
  });

  describe('free and zero-cost models', () => {
    const freeTop = makeModel({ id: 'free-top', family: 'free-top', name: 'Free Top', intelligence: 55.0, cost: 0 });
    const freeLow = makeModel({ id: 'free-low', family: 'free-low', name: 'Free Low', intelligence: 48.0, cost: 0 });

    it('handles free models cleanly without dividing by zero', () => {
      expect(modelInsight(freeTop, [opusXhigh, freeTop], { metric: 'cost', mode: 'scatter' })).toBe(
        'Free ($0 per task) — 7.1 points behind Opus 5.6.',
      );
      expect(modelInsight(freeTop, [opusXhigh, freeTop, freeLow], { metric: 'cost', mode: 'scatter' })).toBe(
        'Highest-scoring free model — 7.1 points behind Opus 5.6.',
      );
      expect(modelInsight(freeLow, [opusXhigh, freeTop, freeLow], { metric: 'cost', mode: 'scatter' })).toBe(
        'Free Top scores 7.0 points higher, also at $0 per task.',
      );
    });

    it('handles free #1 leader and paid models trailing a free leader', () => {
      const freeKing = makeModel({ id: 'free-king', family: 'free-king', name: 'Free King', intelligence: 65.0, cost: 0 });
      expect(modelInsight(freeKing, [freeKing, opusXhigh], { metric: 'cost', mode: 'scatter' })).toBe(
        'Highest score at $0 per task.',
      );
      const paidBehind = modelInsight(opusXhigh, [freeKing, opusXhigh], { metric: 'cost', mode: 'scatter' });
      expect(paidBehind).toBe('Free King scores 2.9 points higher at $0 per task.');
      expect(paidBehind).not.toMatch(/Infinity|NaN/);
    });

    it('handles free model tied for #1 with a paid model', () => {
      const freeTie = makeModel({ id: 'free-tie', family: 'free-tie', name: 'Free Tie', intelligence: 62.1, cost: 0 });
      expect(modelInsight(freeTie, [opusXhigh, freeTie], { metric: 'cost', mode: 'scatter' })).toBe(
        'Tied for highest score, at $0 per task.',
      );
    });
  });

  describe('subscription pricing and API fallback', () => {
    const subPricing = {
      basis: 'subscription' as const,
      apiCost: 4,
      plan: 'Max 20x',
      feeUsd: 200,
      confidence: 'high',
      dataDate: '2026-12-01',
      ratio: 0.25,
      resetBoost: 1,
    };
    const subLeader = makeModel({
      id: 'sub-leader', family: 'sub-leader', name: 'Claude Opus 5.6',
      intelligence: 62.0, cost: 2.0, taskPricing: subPricing,
    });
    const subBudget = makeModel({
      id: 'sub-budget', family: 'sub-budget', name: 'GPT-6.2 Sol',
      intelligence: 54.0, cost: 0.4, taskPricing: subPricing,
    });
    const apiFallback = makeModel({
      id: 'fallback', family: 'fallback', name: 'Fallback Model',
      intelligence: 59.0, cost: 5.0,
      taskPricing: { basis: 'api-fallback', reason: 'No subscription estimate for this model.' },
    });

    it('qualifies subscription insights as estimated cost and marks API fallbacks clearly', () => {
      expect(
        modelInsight(subBudget, [subLeader, subBudget, luna], { metric: 'cost', mode: 'scatter', subscription: true }),
      ).toBe('Highest-scoring model under $1 est. per task.');

      expect(
        modelInsight(apiFallback, [subLeader, apiFallback, subBudget], { metric: 'cost', mode: 'scatter', subscription: true }),
      ).toBe('3.0 points behind Opus 5.6 at 2.5× the cost (API fallback).');
    });
  });

  describe('bar views, missing metrics, and single-model views', () => {
    it('handles single-model and empty datasets cleanly', () => {
      expect(modelInsight(opusXhigh, [], { metric: 'cost', mode: 'scatter' })).toBeNull();
      expect(modelInsight(opusXhigh, [opusXhigh], { metric: 'cost', mode: 'scatter' })).toBe(
        'Only visible model in this view.',
      );
      const freeOnly = makeModel({ id: 'free', family: 'free', name: 'Free', cost: 0 });
      expect(modelInsight(freeOnly, [freeOnly], { metric: 'cost', mode: 'bars' })).toBe(
        'Free ($0 per task) — only visible model in this view.',
      );
    });

    it('compares reasoning efforts cleanly when only one model family is visible', () => {
      const none = makeModel({
        id: 'astra-none', family: 'gpt-6-3-astra', name: 'GPT-6.3 Astra',
        effort: 'none', effortLabel: 'non-reasoning', effortOrder: 0, intelligence: 35.0, cost: 0.2,
      });
      const high = makeModel({
        id: 'astra-high', family: 'gpt-6-3-astra', name: 'GPT-6.3 Astra',
        effort: 'high', effortLabel: 'high', effortOrder: 40, intelligence: 57.6, cost: 2.4,
      });
      expect(modelInsight(high, [none, high], { metric: 'cost', mode: 'scatter' })).toBe(
        'Highest score — 22.6 points ahead of no reasoning at 12× the cost.',
      );
      expect(modelInsight(none, [none, high], { metric: 'cost', mode: 'scatter' })).toBe(
        '22.6 points behind high effort at 92% lower cost.',
      );
    });

    it('falls back cleanly on Intelligence bars when cost is missing', () => {
      const a = makeModel({ id: 'a', family: 'a', name: 'Model A', intelligence: 60.0, cost: null });
      const b = makeModel({ id: 'b', family: 'b', name: 'Model B', intelligence: 55.0, cost: null });
      const c = makeModel({ id: 'c', family: 'c', name: 'Model C', intelligence: 50.0, cost: null });
      expect(modelInsight(a, [a, b, c], { metric: 'intelligence', mode: 'bars' })).toBe(
        'Highest score — 5.0 points ahead of Model B.',
      );
      expect(modelInsight(c, [a, b, c], { metric: 'intelligence', mode: 'bars' })).toBe(
        '10.0 points behind Model A (#3 of 3).',
      );
    });

    it('falls back cleanly on resource bars when intelligence is missing', () => {
      const fast = makeModel({ id: 'fast', family: 'fast', name: 'Fast', intelligence: null, time: 60, cost: 0.5, tokensTotal: 5_000_000 });
      const mid = makeModel({ id: 'mid', family: 'mid', name: 'Mid', intelligence: null, time: 150, cost: 1.5, tokensTotal: 15_000_000 });
      expect(modelInsight(fast, [fast, mid], { metric: 'time', mode: 'bars' })).toBe(
        'Fastest in this view — 60% faster than Mid.',
      );
      expect(modelInsight(mid, [fast, mid], { metric: 'time', mode: 'bars' })).toBe(
        'Rank #2 of 2 — 2.5× slower than Fast.',
      );
      expect(modelInsight(fast, [fast, mid], { metric: 'cost', mode: 'bars' })).toBe(
        'Lowest cost in this view — 67% below Mid.',
      );
      expect(modelInsight(mid, [fast, mid], { metric: 'tokensTotal', mode: 'bars' })).toBe(
        'Rank #2 of 2 — 3× the total tokens of Fast.',
      );
    });

    it('supports higher-is-better speed metrics and extreme savings (>99%)', () => {
      const speedy = makeModel({ id: 'speedy', family: 'speedy', name: 'Speedy', intelligence: 60, speed: 250 });
      const slow = makeModel({ id: 'slow', family: 'slow', name: 'Slow', intelligence: 55, speed: 100 });
      expect(modelInsight(speedy, [speedy, slow], { metric: 'speed', mode: 'bars' })).toBe(
        'Highest score and fastest output speed in this view.',
      );
      expect(modelInsight(slow, [speedy, slow], { metric: 'speed', mode: 'bars' })).toBe(
        '5.0 points behind Speedy at 60% lower speed.',
      );

      // Extreme cost saving (>99%) never rounds to 100% for positive cost.
      const micro = makeModel({ id: 'micro', family: 'micro', name: 'Micro', intelligence: 20.0, cost: 0.001 });
      const tiny = makeModel({ id: 'tiny', family: 'tiny', name: 'Tiny', intelligence: 60.0, cost: 0.01 });
      const giant = makeModel({ id: 'giant', family: 'giant', name: 'Giant', intelligence: 62.0, cost: 10.0 });
      expect(modelInsight(tiny, [giant, tiny, micro], { metric: 'cost', mode: 'scatter' })).toBe(
        '2.0 points behind Giant at >99% lower cost.',
      );
    });
  });
});
