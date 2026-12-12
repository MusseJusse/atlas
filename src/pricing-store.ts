import type { Model } from './data/schema';
import type { PricingSettings } from './data/subscriptions';

export type { PricingSettings, TaskPricing } from './data/subscriptions';

type PricingImpl = {
  capturedAt: string;
  readSubscriptionPlans: (values: string[]) => Record<string, string>;
  subscriptionRows: (rows: Model[], settings: PricingSettings) => Model[];
  pricingDisclosure: (rows: Model[], countResets: boolean) => string[];
};

let pricingImpl: PricingImpl | null = null;
let pricingPromise: Promise<void> | null = null;
let pricingVersion = 0;
const listeners = new Set<() => void>();

export function registerSubscriptions(impl: PricingImpl) {
  if (pricingImpl) return;
  pricingImpl = impl;
  pricingVersion++;
  for (const listener of listeners) listener();
}

export function isSubscriptionsLoaded() {
  return pricingImpl !== null;
}

export function loadSubscriptions(): Promise<void> {
  if (pricingImpl) return Promise.resolve();
  if (!pricingPromise) {
    pricingPromise = import('./data/subscriptions').then(
      () => undefined,
      (error) => {
        pricingPromise = null;
        throw error;
      },
    );
  }
  return pricingPromise;
}

export function subscribePricing(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPricingVersion() {
  return pricingVersion;
}

export function readSubscriptionPlansFromStore(values: string[]): Record<string, string> {
  if (values.length === 0 || !pricingImpl) return {};
  return pricingImpl.readSubscriptionPlans(values);
}

export function subscriptionRowsFromStore(rows: Model[], settings: PricingSettings): Model[] {
  if (settings.pricingMode === 'api' || !pricingImpl) return rows;
  return pricingImpl.subscriptionRows(rows, settings);
}

export function pricingDisclosureFromStore(rows: Model[], countResets: boolean): string[] | undefined {
  return pricingImpl ? pricingImpl.pricingDisclosure(rows, countResets) : undefined;
}

/** Apply subscription estimates only to the two cost views. */
export function usesSubscriptionPricing(viewId: string, settings: PricingSettings) {
  return settings.pricingMode === 'subscription'
    && (viewId === 'cost-intelligence' || viewId === 'cost-task');
}

export function getSubscriptionCapturedAt(): string {
  return pricingImpl?.capturedAt ?? '';
}

export function taskCostLabel(model: Model) {
  return model.taskPricing?.basis === 'subscription' ? 'Estimated subscription cost per task'
    : model.taskPricing?.basis === 'api-fallback' ? 'Cost per task (API fallback)' : 'Cost per task (API)';
}
