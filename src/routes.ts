import type { ComponentType } from 'react';
import { defaultSelected } from './default-selected';
import { lazyModule } from './lazy';
import { hasBenchmarkQueryParams, readSavedPreferences } from './preferences';
import { isCompactViewport, readView } from './view-preference';

const defaultSelectedSet = new Set<string>(defaultSelected);
const barViewIds = new Set(['intelligence', 'cost-task', 'tokens-ranking', 'tokens-total', 'time-task']);

const benchmarks = lazyModule(() => import('./Benchmarks'));
const changelog = lazyModule(() => import('./Changelog'));
const efficiency = lazyModule(() => import('./Efficiency'));
const compare = lazyModule(() => import('./Compare'));
export const sidebarModule = lazyModule(() => import('./Sidebar'));
export const chartSettingsModule = lazyModule(() => import('./ChartSettingsMenu'));

export function getLoadedPage(page: string | null): ComponentType | null {
  if (page === 'changelog') return changelog.get()?.Changelog ?? null;
  if (page === 'efficiency') return efficiency.get()?.Efficiency ?? null;
  if (page === 'compare') return compare.get()?.Compare ?? null;
  return benchmarks.get()?.Benchmarks ?? null;
}

/** Preload only the extra data or chart chunks required by a Benchmarks query string, viewport default, or saved view. Returns null for default desktop `/`. */
export function preloadBenchmarkSearch(search: string): Promise<unknown> | null {
  const params = new URLSearchParams(search);
  const saved = hasBenchmarkQueryParams(search) ? undefined : readSavedPreferences();
  const tasks: Promise<unknown>[] = [];
  const selected = params.get('selected');
  const selectedIds = selected !== null ? selected.split(',') : (saved?.selected ?? []);
  if (selectedIds.some((id) => id !== '' && !defaultSelectedSet.has(id))) {
    tasks.push(import('./models'));
  }
  if (params.get('pricing') === 'subscription' || params.has('plan')) {
    tasks.push(import('./data/subscriptions'));
  }
  const resolvedId = readView(search, isCompactViewport(), saved);
  if (barViewIds.has(resolvedId)) {
    const phone = typeof matchMedia === 'function' && matchMedia('(max-width: 600px)').matches;
    tasks.push(import('./charts/lazy-views').then<unknown>((m) => (phone ? m.rankingModule : m.barPlotModule).load()));
  }
  return tasks.length ? Promise.all(tasks) : null;
}

export function preloadPage(page: string | null, search = ''): Promise<unknown> | null {
  if (page === 'changelog') return changelog.get() ? null : changelog.load();
  if (page === 'efficiency') return efficiency.get() ? null : efficiency.load();
  if (page === 'compare') return compare.get() ? null : compare.load();
  const tasks: Promise<unknown>[] = [];
  if (!benchmarks.get()) tasks.push(benchmarks.load());
  const searchPreload = preloadBenchmarkSearch(search);
  if (searchPreload) tasks.push(searchPreload);
  return tasks.length ? Promise.all(tasks) : null;
}

/** Link to open Compare with this model and reasoning level pre-loaded when it has an Intelligence score. */
export function compareHref(model: { family: string; effort: string; intelligence: number | null }) {
  return model.intelligence !== null ? `?page=compare&left=${encodeURIComponent(`${model.family}-${model.effort}`)}` : null;
}

export function preloadSection(href: string) {
  const query = href.indexOf('?');
  const search = query >= 0 ? href.slice(query) : '';
  void preloadPage(new URLSearchParams(search).get('page'), search)?.catch(() => {});
}
