import snapshot from 'virtual:subscriptions';
import type { Model } from './schema';
import type { SubscriptionModel, SubscriptionPlan, SubscriptionSnapshot } from './subscription-schema';

export const subscriptionSource = snapshot;
/** Plans are keyed by provider. A provider without one uses each model's default plan. */
export type Pricing = { mode: 'api' | 'subscription'; plans: Partial<Record<string, string>>; countResets: boolean };
export type TaskPricing =
  | { basis: 'api-fallback'; reason: string }
  | { basis: 'subscription'; apiCost: number | null; plan: string; feeUsd: number; confidence: string;
      dataDate: string; ratio: number; resetBoost: number; sameAs?: string; reading?: string };

const byFamily = new Map(snapshot.models.map((model) => [model.family, model]));
export const subscriptionProviders = [...new Map(snapshot.models.map((model) => [model.provider, {
  id: model.provider, name: model.providerName,
  plans: [...new Map(snapshot.models.filter((other) => other.provider === model.provider)
    .flatMap<SubscriptionPlan>((other) => other.plans).map((plan) => [plan.id, plan])).values()]
    .sort((a, b) => a.feeUsd - b.feeUsd || a.id.localeCompare(b.id)),
}])).values()];

/** Read `provider:plan` pairs, discarding unknown plans. */
export function readPlans(values: readonly string[]): Pricing['plans'] {
  return Object.fromEntries(subscriptionProviders.flatMap(({ id, plans }) =>
    plans.filter((plan) => values.includes(`${id}:${plan.id}`)).slice(0, 1).map((plan) => [id, plan.id])));
}

export function blendedApiPrice(model: Extract<SubscriptionModel, { mix: unknown }>) {
  return model.mix.cache * model.apiPrices.cached + model.mix.input * model.apiPrices.input
    + model.mix.cacheWrite * model.apiPrices.cacheWrite + model.mix.output * model.apiPrices.output;
}

/** Source-linked bonus events only. Banked/targeted resets never earn a discount. */
export function resetBoost(tracker: SubscriptionSnapshot['resets'][number], generatedAt: string) {
  const end = Date.parse(generatedAt);
  const start = end - 30 * 864e5;
  const events = tracker.events.filter((event) => event.kind !== 'banked')
    .toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at));
  let weeks = 0;
  for (const [index, event] of events.entries()) {
    const at = Date.parse(event.at);
    if (at <= start || at > end || !event.providerConfirmed || event.scope !== 'all') continue;
    if (tracker.clock === 'fixed') { weeks += 1; continue; }
    const previous = events[index - 1];
    // An unconfirmed intervening event makes the prior cycle boundary unknown.
    if (!previous?.providerConfirmed || previous.scope !== 'all') continue;
    const elapsedDays = (at - Date.parse(previous.at)) / 864e5;
    // The new full week displaces the unspent remainder of the previous weekly cycle.
    weeks += (elapsedDays % 7) / 7;
  }
  // Bonus weeks per 30 days, relative to a base allowance of one weekly pool per seven days.
  return 1 + weeks * 7 / 30;
}

const resetBoosts = new Map(snapshot.resets.map((tracker) =>
  [tracker.provider, resetBoost(tracker, snapshot.sourceGeneratedAt)]));

/** Resolve only the main Intelligence Index task costs, preserving every measured API value. */
export function subscriptionRows(rows: Model[], pricing: Pricing): Model[] {
  if (pricing.mode === 'api') return rows;
  return rows.map((model) => {
    const fallback = (reason: string): Model => ({ ...model, taskPricing: { basis: 'api-fallback', reason } });
    const data = byFamily.get(model.family);
    if (!data) return fallback('No subscription estimate for this model.');
    const planId = pricing.plans[data.provider] ?? data.defaultPlan;
    const plan = data.plans.find((plan) => plan.id === planId);
    if (!plan) return fallback('Selected plan has no estimate for this model.');
    // Benchmark refreshes also change scores and unrelated models. Validate rates per model.
    if (model.inputPrice !== data.apiPrices.input || model.outputPrice !== data.apiPrices.output)
      return fallback('API prices changed since the subscription capture.');
    const apiPrice = 'mix' in data ? blendedApiPrice(data) : 1;
    if (apiPrice <= 0) return fallback('No comparable API token price.');
    const boost = pricing.countResets ? resetBoosts.get(data.provider) ?? 1 : 1;
    const ratio = ('apiRatio' in plan ? plan.apiRatio : plan.usdPerMtok / apiPrice) / boost;
    return { ...model, cost: model.cost === null ? null : model.cost * ratio, taskPricing: {
      basis: 'subscription', apiCost: model.cost, plan: plan.id, feeUsd: plan.feeUsd,
      confidence: plan.confidence, dataDate: data.dataDate, ratio, resetBoost: boost,
      sameAs: data.sameAs, reading: 'reading' in plan ? plan.reading : undefined,
    } };
  });
}

/** Say what the estimates assume, for the chart's accessible description. */
export function pricingDisclosure(rows: readonly Model[], countResets: boolean) {
  const estimates = rows.flatMap(({ taskPricing }) => (taskPricing?.basis === 'subscription' ? [taskPricing] : []));
  const plans = [...new Set(estimates.map((estimate) => estimate.plan))].join(', ') || 'none';
  return [
    `Estimated subscription pricing. One model uses the full allowance. ${estimates.some((estimate) => estimate.reading)
      ? 'Uses MyPriors API-cost ratios where available and an external coding token mix otherwise.'
      : 'External coding token mix across reasoning levels.'}`,
    `MyPriors pricing captured ${snapshot.capturedAt.slice(0, 10)}. Plans: ${plans}.`,
    `${countResets ? 'Includes confirmed' : 'Excludes'} bonus resets. ${estimates.length < rows.length ? 'Includes API fallback.' : 'Subscription estimates only.'}`,
  ].join(' ');
}
