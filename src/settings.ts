import { readPlans, type Pricing } from './data/subscriptions';
import { defaultSelected } from './default-selected';
import { metrics, type Metric } from './formatModel';
import { familyIds } from './models';
import { defaultExcluded, knownEfforts, knownIds, readPreferences, sameIds } from './preferences';
import { defaultView, viewIds, type ViewId } from './views';

export type Settings = {
  view: ViewId;
  selected: readonly string[];
  excluded: readonly string[];
  frontier: boolean;
  labels: boolean;
  /** One bar per configuration, side by side per model, or stacked into one bar per model. */
  bars: 'separate' | 'grouped' | 'combined';
  /** Null follows the chart's own default order. */
  sort: 'asc' | 'desc' | null;
  /** Scatter views on a linear axis. The rest use a log axis. */
  linear: readonly ViewId[];
  pricing: Pricing;
};
export type UpdateSettings = (patch: Partial<Settings>) => void;

export const defaults: Omit<Settings, 'view'> = {
  selected: defaultSelected,
  excluded: defaultExcluded,
  frontier: false,
  labels: true,
  bars: 'grouped',
  sort: null,
  linear: [],
  pricing: { mode: 'api', plans: {}, countResets: false },
};

const settingParams = ['selected', 'excluded', 'chart', 'pricing', 'plan', 'resets', 'frontier', 'labels', 'grouped', 'combined', 'sort', 'linear'];

/** A URL that sets anything describes the whole view. Otherwise saved preferences fill in. */
export function readSettings(search: string): Settings {
  const params = new URLSearchParams(search);
  if (!settingParams.some((name) => params.has(name))) {
    const { selected = defaults.selected, excluded = defaults.excluded, chart = defaultView() } = readPreferences();
    return { ...defaults, selected, excluded, view: chart };
  }
  const ids = (name: string) => params.get(name)?.split(',');
  const selected = ids('selected');
  const excluded = ids('excluded');
  const [sort = null] = knownIds([params.get('sort')], ['asc', 'desc'] as const);
  // Before axis menus, tokens bars were the tokens-task view with scatter turned off.
  const oldTokenBars = params.get('chart') === 'tokens-task' && params.get('scatter') === 'false';
  const [view = defaultView()] = knownIds([oldTokenBars ? 'tokens-ranking' : params.get('chart')], viewIds);
  return {
    view,
    selected: selected ? knownIds(selected, familyIds) : defaults.selected,
    excluded: excluded ? knownEfforts(excluded) : defaults.excluded,
    frontier: params.get('frontier') === 'true',
    labels: params.get('labels') !== 'false',
    bars: params.get('grouped') === 'false' ? 'separate' : params.get('combined') === 'true' ? 'combined' : 'grouped',
    sort,
    linear: knownIds(ids('linear') ?? [], viewIds),
    pricing: {
      mode: params.get('pricing') === 'subscription' ? 'subscription' : 'api',
      plans: readPlans(params.getAll('plan')),
      countResets: params.get('resets') === 'true',
    },
  };
}

/** The shortest URL that reads back as these settings. */
export function settingsUrl({ view, selected, excluded, frontier, labels, bars, sort, linear, pricing }: Settings) {
  const entries: [name: string, value: string | false | null][] = [
    ['selected', !sameIds(selected, defaults.selected) && selected.join(',')],
    ['excluded', !sameIds(excluded, defaults.excluded) && excluded.join(',')],
    ['pricing', pricing.mode === 'subscription' && 'subscription'],
    ...Object.entries(pricing.plans).sort(([a], [b]) => a.localeCompare(b)).map(([provider, plan]): [string, string] => ['plan', `${provider}:${plan}`]),
    ['resets', pricing.countResets && 'true'],
    ['frontier', frontier && 'true'],
    ['labels', !labels && 'false'],
    ['grouped', bars === 'separate' && 'false'],
    ['combined', bars === 'combined' && 'true'],
    ['sort', sort],
    ['linear', linear.length > 0 && linear.join(',')],
    ['chart', view !== defaultView() && view],
  ];
  const params = new URLSearchParams(entries.filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  return params.size ? `?${params}` : '/';
}

/** Phone rankings put the better end first unless the user chose an order. */
export function sortOrder(metric: Metric, phone: boolean, sort: Settings['sort']) {
  return sort ?? (phone && metrics[metric].higherIsBetter ? 'desc' : 'asc');
}
