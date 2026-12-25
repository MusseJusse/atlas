import type { Model } from './data/schema';
import { lateStore } from './lazy';
import type { PricingSettings } from './data/subscriptions';

export type { PricingSettings } from './data/subscriptions';

type PricingImpl = {
  capturedAt: string;
  readSubscriptionPlans: (values: string[]) => Record<string, string>;
  subscriptionRows: (rows: Model[], settings: PricingSettings) => Model[];
  pricingDisclosure: (rows: Model[], countResets: boolean) => string[];
};

export const pricingStore = lateStore<PricingImpl>();

export function readSubscriptionPlansFromStore(values: string[]): Record<string, string> {
  return pricingStore.get()?.readSubscriptionPlans(values) ?? {};
}

export function subscriptionRowsFromStore(rows: Model[], settings: PricingSettings): Model[] {
  return pricingStore.get()?.subscriptionRows(rows, settings) ?? rows;
}

export function pricingDisclosureFromStore(rows: Model[], countResets: boolean): string[] | undefined {
  return pricingStore.get()?.pricingDisclosure(rows, countResets);
}

export function getSubscriptionCapturedAt(): string {
  return pricingStore.get()?.capturedAt ?? '';
}

export function taskCostLabel(model: Model) {
  return model.taskPricing?.basis === 'subscription' ? 'Estimated subscription cost per task'
    : model.taskPricing?.basis === 'api-fallback' ? 'Cost per task (API fallback)' : 'Cost per task (API)';
}
