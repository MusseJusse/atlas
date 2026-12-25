import { getFamilyIds } from './catalog-store';
import { defaultSelected } from './model-presentation';
import { metrics, views, type Metric, type ViewId } from './chart-definitions';
import { readSubscriptionPlansFromStore, type PricingSettings } from './pricing-store';
import { effortGroup, efforts } from './data/efforts';

export type Settings = PricingSettings & {
  selected: string[];
  excluded: string[];
  frontier: boolean;
  labels: boolean;
  grouped: boolean;
  combined: boolean;
  descending: boolean | null;
  linear: ViewId[];
};
export const defaults: Settings = {
  selected: defaultSelected,
  excluded: ['none', 'max'],
  frontier: false,
  pricingMode: 'api',
  subscriptionPlans: {},
  countResets: false,
  labels: true,
  grouped: true,
  combined: false,
  descending: null,
  linear: [],
};

/** Keep known URL IDs once, in the order they first appeared. */
function readIds<Id extends string>(value: string, known: readonly Id[]): Id[] {
  return [...new Set(value.split(','))].filter((id): id is Id =>
    known.some((knownId) => knownId === id),
  );
}

export function readSettings(search: string): Settings {
  const params = new URLSearchParams(search);
  const selected = params.get('selected');
  const excluded = params.get('excluded');
  return {
    selected: selected === null
      ? defaults.selected
      : readIds(selected, getFamilyIds()),
    excluded: excluded === null
      ? defaults.excluded
      : readIds(excluded.split(',').map(effortGroup).join(','), efforts),
    pricingMode: params.get('pricing') === 'subscription' ? 'subscription' : 'api',
    subscriptionPlans: readSubscriptionPlansFromStore(params.getAll('plan')),
    countResets: params.get('resets') === 'true',
    frontier: params.get('frontier') === 'true',
    labels: params.get('labels') !== 'false',
    grouped: params.get('grouped') !== 'false',
    combined: params.get('combined') === 'true',
    descending: params.get('sort') === 'desc' ? true : params.get('sort') === 'asc' ? false : null,
    linear: readIds(params.get('linear') ?? '', views.map((view) => view.id)),
  };
}

export function readView(search: string): ViewId {
  const params = new URLSearchParams(search);
  const id = params.get('chart');
  // Before axis menus, tokens bars were the tokens-task view with scatter turned off.
  if (id === 'tokens-task' && params.get('scatter') === 'false') return 'tokens-ranking';
  return views.find((view) => view.id === id)?.id ?? views[0].id;
}

/** Mobile ranges put the better end first unless the user chose an order. */
export function chartDescending(metric: Metric, phone: boolean, descending: Settings['descending']) {
  return descending ?? (phone && metrics[metric].higherIsBetter);
}

/** Turning a default off and on again moves it to the end, so order doesn't count. */
function sameIds(ids: string[], others: string[]) {
  return ids.length === others.length && ids.every((id) => others.includes(id));
}

export function writeSettings(settings: Settings, view: ViewId) {
  const params = new URLSearchParams();
  if (!sameIds(settings.selected, defaults.selected))
    params.set('selected', settings.selected.join(','));
  if (!sameIds(settings.excluded, defaults.excluded))
    params.set('excluded', settings.excluded.join(','));
  if (settings.pricingMode === 'subscription') params.set('pricing', 'subscription');
  for (const [provider, plan] of Object.entries(readSubscriptionPlansFromStore(Object.entries(settings.subscriptionPlans).map(([provider, plan]) => `${provider}:${plan}`))).sort(([a], [b]) => a.localeCompare(b)))
    params.append('plan', `${provider}:${plan}`);
  if (settings.countResets) params.set('resets', 'true');
  if (settings.frontier) params.set('frontier', 'true');
  if (!settings.labels) params.set('labels', 'false');
  if (!settings.grouped) params.set('grouped', 'false');
  if (settings.combined) params.set('combined', 'true');
  if (settings.descending !== null) params.set('sort', settings.descending ? 'desc' : 'asc');
  if (settings.linear.length) params.set('linear', settings.linear.join(','));
  if (view !== views[0].id) params.set('chart', view);
  return params.size ? `?${params}` : '/';
}
