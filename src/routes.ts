import type { ComponentType } from 'react';
import { defaultSelected } from './default-selected';
import { lazyModule } from './lazy';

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

/** Preload only the extra data or chart chunks required by a Benchmarks query string. Returns null for default `/`. */
export function preloadBenchmarkSearch(search: string): Promise<unknown> | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const tasks: Promise<unknown>[] = [];
  const selected = params.get('selected');
  if (selected !== null && selected.split(',').some((id) => id !== '' && !defaultSelectedSet.has(id))) {
    tasks.push(import('./models'));
  }
  if (params.get('pricing') === 'subscription' || params.has('plan')) {
    tasks.push(import('./data/subscriptions'));
  }
  const chartParam = params.get('chart');
  const resolvedId = chartParam === 'tokens-task' && params.get('scatter') === 'false' ? 'tokens-ranking' : chartParam;
  if (resolvedId && barViewIds.has(resolvedId)) {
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

export function preloadSection(href: string) {
  void preloadPage(new URLSearchParams(href).get('page'))?.catch(() => {});
}
