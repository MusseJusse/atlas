import { expect, it } from 'vitest';
import { models } from '../models';
import type { SubscriptionSnapshot } from './subscription-schema';
import { blendedApiPrice, pricingDisclosure, readSubscriptionPlans, resetBoost, subscriptionRows, subscriptionSource } from './subscriptions';
import { defaults, readSettings, writeSettings } from '../state';

it('names an existing default plan for every model', () => {
  for (const data of subscriptionSource.models) {
    expect(data.plans.some((plan) => plan.id === data.defaultPlan)).toBe(true);
  }
});

const settings = { ...defaults, pricingMode: 'subscription' as const };
// Exercise a matching capture independently of the live benchmark snapshot.
const captured = subscriptionSource.models.find(
  (model) => 'mix' in model && model.plans.some((plan) => plan.id === 'ChatGPT Plus'),
)!;
const sol = {
  ...models[0]!,
  id: `${captured.family}-xhigh`,
  family: captured.family,
  cost: 0.4,
  intelligence: 50,
  inputPrice: captured.apiPrices.input,
  outputPrice: captured.apiPrices.output,
};

it('uses the exact external mix and selected plan without rounding or mutating measured values', () => {
  const data = captured;
  if (!('mix' in data)) throw new Error('Expected a token-price estimate for GPT-6.2 Sol.');
  expect(blendedApiPrice({ ...data,
    mix: { cache: 0.5, input: 0.25, cacheWrite: 0.125, output: 0.125 },
    apiPrices: { cached: 1, input: 4, cacheWrite: 8, output: 16 },
  })).toBe(4.5);
  const selected = { ...settings, subscriptionPlans: { openai: 'ChatGPT Plus' } };
  const [priced] = subscriptionRows([sol], selected);
  const plan = data.plans.find((plan) => plan.id === 'ChatGPT Plus')!;
  expect(priced?.cost).toBe(sol.cost! * (plan.usdPerMtok / blendedApiPrice(data)));
  expect(priced?.taskPricing).toMatchObject({ basis: 'subscription', apiCost: sol.cost, plan: 'ChatGPT Plus' });
  expect(sol.taskPricing).toBeUndefined();
  expect(subscriptionRows([sol], defaults)[0]).toBe(sol);
});

it('preserves missing/zero costs and explicitly falls back for unknown models, plans or changed API prices', () => {
  expect(subscriptionRows([{ ...sol, cost: null }], settings)[0]?.cost).toBeNull();
  expect(subscriptionRows([{ ...sol, cost: 0 }], settings)[0]?.cost).toBe(0);
  for (const [model, config] of [
    [{ ...sol, family: 'future-sol' }, settings],
    [sol, { ...settings, subscriptionPlans: { openai: 'unknown' } }],
    [{ ...sol, outputPrice: 99 }, settings],
  ] as const) {
    const [priced] = subscriptionRows([model], config);
    expect(priced?.cost).toBe(model.cost);
    expect(priced?.taskPricing?.basis).toBe('api-fallback');
  }
});

it('round trips pricing controls and ignores unsupported URL plans', () => {
  const configured = { ...settings, countResets: true, subscriptionPlans: { anthropic: 'Claude Max 5x', openai: 'ChatGPT Plus' } };
  expect(readSettings(writeSettings(configured, 'cost-task'))).toEqual(configured);
  expect(readSubscriptionPlans(['openai:nope', 'unknown:ChatGPT Plus'])).toEqual({});
  expect(readSettings('?pricing=unknown').pricingMode).toBe('api');
});

type Tracker = SubscriptionSnapshot['resets'][number];
const event = (at: string, extra = {}) => ({ at, kind: 'reset' as const, scope: 'all', source: 'https://example.com/reset', providerConfirmed: true, ...extra });
const generatedAt = '2026-11-01T00:00:00.000Z';
function resetTracker(clock: 'fixed' | 'restart', events: Tracker['events']): Tracker {
  return { provider: 'test', clock, source: 'https://example.com', events };
}

it('counts only eligible fixed-clock bonus events inside the capture-ended window', () => {
  const tracker = resetTracker('fixed', [
    event('2026-10-02T00:00:00.000Z'), // exact cutoff excluded
    event('2026-10-10T00:00:00.000Z'),
    event('2026-10-11T00:00:00.000Z', { kind: 'banked' }),
    event('2026-10-12T00:00:00.000Z', { scope: 'affected users' }),
    event('2026-10-13T00:00:00.000Z', { providerConfirmed: false }),
    event('2026-11-01T00:00:00.000Z'), // exact end included
    event('2026-11-02T00:00:00.000Z'),
  ]);
  expect(resetBoost(tracker, generatedAt)).toBeCloseTo(1 + 2 * 7 / 30, 14);
});

it('subtracts displaced weekly allowance for restarted clocks and requires prior cycle evidence', () => {
  const tracker = resetTracker('restart', [event('2026-10-01T00:00:00.000Z'), event('2026-10-04T12:00:00.000Z')]);
  expect(resetBoost(tracker, generatedAt)).toBeCloseTo(1 + 0.5 * 7 / 30, 14);
  expect(resetBoost(resetTracker('restart', [event('2026-10-10T00:00:00.000Z')]), generatedAt)).toBe(1);
  expect(resetBoost(resetTracker('restart', [event('2026-10-01T00:00:00.000Z'), event('2026-10-08T00:00:00.000Z')]), generatedAt)).toBe(1);
  expect(resetBoost(resetTracker('restart', [event('2026-10-01T00:00:00.000Z', { providerConfirmed: false }), event('2026-10-04T12:00:00.000Z')]), generatedAt)).toBe(1);
});

it('applies the captured reset boost', () => {
  const [baseline] = subscriptionRows([sol], settings);
  const [reset] = subscriptionRows([sol], { ...settings, countResets: true });
  const tracker = subscriptionSource.resets.find((reset) => reset.provider === captured.provider)!;
  const boost = resetBoost(tracker, subscriptionSource.sourceGeneratedAt);
  expect(reset?.taskPricing).toMatchObject({ basis: 'subscription', resetBoost: boost });
  expect(reset?.cost).toBeCloseTo(baseline!.cost! / boost, 14);
  expect(pricingDisclosure([baseline!], false).join(' ')).toContain('External coding token mix');
});

it('applies direct API ratios and carries shared-allowance provenance', () => {
  const price = (data: SubscriptionSnapshot['models'][number]) => subscriptionRows([{
    ...sol, family: data.family, inputPrice: data.apiPrices.input, outputPrice: data.apiPrices.output,
  }], settings)[0]!;
  const direct = subscriptionSource.models.find((model) => !('mix' in model))!;
  const plan = direct.plans.find((plan) => plan.id === direct.defaultPlan)!;
  if (!('apiRatio' in plan)) throw new Error('Expected a direct API ratio.');
  expect(price(direct).cost).toBe(sol.cost! * plan.apiRatio);
  expect(price(direct).taskPricing).toMatchObject({ basis: 'subscription', plan: plan.id, reading: plan.reading });
  const shared = subscriptionSource.models.find((model) => model.sameAs)!;
  expect(price(shared).taskPricing).toMatchObject({ basis: 'subscription', sameAs: shared.sameAs });
});

it('uses refreshed task costs and isolates changed API rates to the affected model', () => {
  const refreshed = { ...sol, cost: sol.cost! * 2, intelligence: sol.intelligence! + 1 };
  const [baseline, priced, fallback] = subscriptionRows([
    sol, refreshed, { ...sol, id: 'changed-prices', inputPrice: 99 },
  ], settings);
  expect(priced?.cost).toBe(baseline!.cost! * 2);
  expect(priced?.intelligence).toBe(refreshed.intelligence);
  expect(priced?.taskPricing?.basis).toBe('subscription');
  expect(fallback?.cost).toBe(sol.cost);
  expect(fallback?.taskPricing).toEqual({ basis: 'api-fallback', reason: 'API prices changed since the subscription capture.' });
});

it('only discloses fallback when the rendered chart rows contain fallback models', () => {
  const rows = subscriptionRows([sol, { ...sol, family: 'unknown' }], settings);
  expect(pricingDisclosure(rows, false).join(' ')).toContain('Includes API fallback');
  expect(pricingDisclosure(rows.filter((row) => row.taskPricing?.basis === 'subscription'), false).join(' ')).not.toContain('Includes API fallback');
});
