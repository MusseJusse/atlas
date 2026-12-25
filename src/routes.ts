import type { ComponentType } from 'react';
import { defaultSelected } from './default-selected';

const defaultSelectedSet = new Set<string>(defaultSelected);
const barViewIds = new Set(['intelligence', 'cost-task', 'tokens-ranking', 'tokens-total', 'time-task']);

let benchmarksComponent: ComponentType | null = null;
let changelogComponent: ComponentType | null = null;
let efficiencyComponent: ComponentType | null = null;
let compareComponent: ComponentType | null = null;
let openModelsComponent: ComponentType | null = null;
let sidebarModule: typeof import('./Sidebar') | null = null;
let chartSettingsModule: typeof import('./ChartSettingsMenu') | null = null;

let benchmarksPromise: Promise<{ Benchmarks: ComponentType }> | null = null;
let changelogPromise: Promise<{ Changelog: ComponentType }> | null = null;
let efficiencyPromise: Promise<{ Efficiency: ComponentType }> | null = null;
let comparePromise: Promise<{ Compare: ComponentType }> | null = null;
let openModelsPromise: Promise<{ OpenModels: ComponentType }> | null = null;
let sidebarPromise: Promise<typeof import('./Sidebar')> | null = null;
let chartSettingsPromise: Promise<typeof import('./ChartSettingsMenu')> | null = null;

export const loadBenchmarks = () => {
  if (!benchmarksPromise) {
    benchmarksPromise = import('./Benchmarks').then(
      (mod) => {
        benchmarksComponent = mod.Benchmarks;
        return mod;
      },
      (error) => {
        benchmarksPromise = null;
        throw error;
      },
    );
  }
  return benchmarksPromise;
};

export const loadChangelog = () => {
  if (!changelogPromise) {
    changelogPromise = import('./Changelog').then(
      (mod) => {
        changelogComponent = mod.Changelog;
        return mod;
      },
      (error) => {
        changelogPromise = null;
        throw error;
      },
    );
  }
  return changelogPromise;
};

export const loadEfficiency = () => {
  if (!efficiencyPromise) {
    efficiencyPromise = import('./Efficiency').then(
      (mod) => {
        efficiencyComponent = mod.Efficiency;
        return mod;
      },
      (error) => {
        efficiencyPromise = null;
        throw error;
      },
    );
  }
  return efficiencyPromise;
};

export const loadCompare = () => {
  if (!comparePromise) {
    comparePromise = import('./Compare').then(
      (mod) => {
        compareComponent = mod.Compare;
        return mod;
      },
      (error) => {
        comparePromise = null;
        throw error;
      },
    );
  }
  return comparePromise;
};

export const loadOpenModels = () => {
  if (!openModelsPromise) {
    openModelsPromise = import('./OpenModels').then(
      (mod) => {
        openModelsComponent = mod.OpenModels;
        return mod;
      },
      (error) => {
        openModelsPromise = null;
        throw error;
      },
    );
  }
  return openModelsPromise;
};

export const loadSidebar = () => {
  if (sidebarModule) return Promise.resolve(sidebarModule);
  if (!sidebarPromise) {
    sidebarPromise = import('./Sidebar').then(
      (mod) => {
        sidebarModule = mod;
        return mod;
      },
      (error) => {
        sidebarPromise = null;
        throw error;
      },
    );
  }
  return sidebarPromise;
};

export function getLoadedSidebar() {
  return sidebarModule;
}

export const loadChartSettings = () => {
  if (chartSettingsModule) return Promise.resolve(chartSettingsModule);
  if (!chartSettingsPromise) {
    chartSettingsPromise = import('./ChartSettingsMenu').then(
      (mod) => {
        chartSettingsModule = mod;
        return mod;
      },
      (error) => {
        chartSettingsPromise = null;
        throw error;
      },
    );
  }
  return chartSettingsPromise;
};

export function getLoadedChartSettings() {
  return chartSettingsModule;
}

export function getLoadedPage(page: string | null): ComponentType | null {
  if (page === 'changelog') return changelogComponent;
  if (page === 'efficiency') return efficiencyComponent;
  if (page === 'compare') return compareComponent;
  if (page === 'open-models') return openModelsComponent;
  return benchmarksComponent;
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
    tasks.push(import('./charts/lazy-views').then<unknown>((m) => (phone ? m.loadRanking() : m.loadBarPlot())));
  }
  return tasks.length ? Promise.all(tasks) : null;
}

export function preloadPage(page: string | null, search = ''): Promise<unknown> | null {
  if (page === 'changelog') return changelogComponent ? null : loadChangelog();
  if (page === 'efficiency') return efficiencyComponent ? null : loadEfficiency();
  if (page === 'compare') return compareComponent ? null : loadCompare();
  if (page === 'open-models') return openModelsComponent ? null : loadOpenModels();
  const tasks: Promise<unknown>[] = [];
  if (!benchmarksComponent) tasks.push(loadBenchmarks());
  const searchPreload = preloadBenchmarkSearch(search);
  if (searchPreload) tasks.push(searchPreload);
  return tasks.length ? Promise.all(tasks) : null;
}

export function preloadSection(href: string) {
  if (href === '/') void loadBenchmarks().catch(() => {});
  else if (href === '?page=changelog') void loadChangelog().catch(() => {});
  else if (href === '?page=efficiency') void loadEfficiency().catch(() => {});
  else if (href === '?page=compare') void loadCompare().catch(() => {});
  else if (href === '?page=open-models') void loadOpenModels().catch(() => {});
}
