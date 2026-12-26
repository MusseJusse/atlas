import { getFamilyIds } from './catalog-store';
import { defaultSelected } from './default-selected';
import { metrics, views, type Metric, type ViewId } from './chart-definitions';
export { defaultView, readView } from './view-preference';
import { readSubscriptionPlansFromStore, type PricingSettings } from './pricing-store';
import { defaultExcluded, hasBenchmarkQueryParams, type SavedPreferences } from './preferences';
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
  excluded: [...defaultExcluded],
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

function resolveSavedSelected(savedSelected: readonly string[] | undefined): string[] {
  if (!savedSelected?.length) return defaults.selected;
  const known = getFamilyIds();
  const valid = [...new Set(savedSelected)].filter((id) => known.includes(id));
  return valid.length ? valid : defaults.selected;
}

function resolveSavedExcluded(savedExcluded: readonly string[] | undefined): string[] {
  if (savedExcluded === undefined) return defaults.excluded;
  if (savedExcluded.length === 0) return [];
  const valid = [...new Set(savedExcluded.map(effortGroup))].filter((id) =>
    efforts.some((effort) => effort === id),
  );
  return valid.length ? valid : defaults.excluded;
}

export function readSettings(search: string, saved?: SavedPreferences): Settings {
  const params = new URLSearchParams(search);
  const useSaved = saved !== undefined && !hasBenchmarkQueryParams(search);
  const selected = params.get('selected');
  const excluded = params.get('excluded');
  return {
    selected: selected !== null
      ? readIds(selected, getFamilyIds())
      : useSaved
        ? resolveSavedSelected(saved.selected)
        : defaults.selected,
    excluded: excluded !== null
      ? readIds(excluded.split(',').map(effortGroup).join(','), efforts)
      : useSaved
        ? resolveSavedExcluded(saved.excluded)
        : defaults.excluded,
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

/** Mobile ranges put the better end first unless the user chose an order. */
export function chartDescending(metric: Metric, phone: boolean, descending: Settings['descending']) {
  return descending ?? (phone && metrics[metric].higherIsBetter);
}

/** Turning a default off and on again moves it to the end, so order doesn't count. */
function sameIds(ids: string[], others: string[]) {
  return ids.length === others.length && ids.every((id) => others.includes(id));
}

export function writeSettings(
  settings: Settings,
  view: ViewId,
  defaultViewId: ViewId = views[0].id,
) {
  const params = new URLSearchParams();
  if (!sameIds(settings.selected, defaults.selected))
    params.set('selected', settings.selected.join(','));
  if (!sameIds(settings.excluded, defaults.excluded))
    params.set('excluded', settings.excluded.join(','));
  if (settings.pricingMode === 'subscription') params.set('pricing', 'subscription');
  for (const [provider, plan] of Object.entries(settings.subscriptionPlans).sort(([a], [b]) => a.localeCompare(b)))
    params.append('plan', `${provider}:${plan}`);
  if (settings.countResets) params.set('resets', 'true');
  if (settings.frontier) params.set('frontier', 'true');
  if (!settings.labels) params.set('labels', 'false');
  if (!settings.grouped) params.set('grouped', 'false');
  if (settings.combined) params.set('combined', 'true');
  if (settings.descending !== null) params.set('sort', settings.descending ? 'desc' : 'asc');
  if (settings.linear.length) params.set('linear', settings.linear.join(','));
  if (view !== defaultViewId) params.set('chart', view);
  return params.size ? `?${params}` : '/';
}
