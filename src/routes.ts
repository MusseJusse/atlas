import type { ComponentType } from 'react';
import { views } from './chart-definitions';
import { isFullCatalogLoaded, loadFullCatalog, needsFullCatalog } from './catalog-store';
import { isSubscriptionsLoaded, loadSubscriptions } from './pricing-store';
import { getLoadedBarPlot, getLoadedRanking, loadBarPlot, loadRanking } from './charts/lazy-views';

let changelogComponent: ComponentType | null = null;
let efficiencyComponent: ComponentType | null = null;
let vibesComponent: ComponentType | null = null;
let sidebarModule: typeof import('./Sidebar') | null = null;
let chartSettingsModule: typeof import('./ChartSettingsMenu') | null = null;

let changelogPromise: Promise<{ Changelog: ComponentType }> | null = null;
let efficiencyPromise: Promise<{ Efficiency: ComponentType }> | null = null;
let vibesPromise: Promise<{ Vibes: ComponentType }> | null = null;
let sidebarPromise: Promise<typeof import('./Sidebar')> | null = null;
let chartSettingsPromise: Promise<typeof import('./ChartSettingsMenu')> | null = null;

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

export const loadVibes = () => {
  if (!vibesPromise) {
    vibesPromise = import('./Vibes').then(
      (mod) => {
        vibesComponent = mod.Vibes;
        return mod;
      },
      (error) => {
        vibesPromise = null;
        throw error;
      },
    );
  }
  return vibesPromise;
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
  if (page === 'vibes') return vibesComponent;
  return null;
}

export function preloadPage(page: string | null): Promise<unknown> | null {
  if (page === 'changelog') return loadChangelog();
  if (page === 'efficiency') return loadEfficiency();
  if (page === 'vibes') return loadVibes();
  return null;
}

export function preloadSection(href: string) {
  if (href === '?page=changelog') void loadChangelog().catch(() => {});
  else if (href === '?page=efficiency') void loadEfficiency().catch(() => {});
  else if (href === '?page=vibes') void loadVibes().catch(() => {});
}

/** Preload only the extra data or chart chunks required by a Benchmarks query string. Returns null for default `/`. */
export function preloadBenchmarkSearch(search: string): Promise<unknown> | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const tasks: Promise<unknown>[] = [];
  const selected = params.get('selected');
  if (selected !== null && !isFullCatalogLoaded() && needsFullCatalog(selected.split(','))) {
    tasks.push(loadFullCatalog());
  }
  if ((params.get('pricing') === 'subscription' || params.has('plan')) && !isSubscriptionsLoaded()) {
    tasks.push(loadSubscriptions());
  }
  const chartParam = params.get('chart');
  const resolvedId = chartParam === 'tokens-task' && params.get('scatter') === 'false' ? 'tokens-ranking' : chartParam;
  const view = views.find((v) => v.id === resolvedId) ?? views[0];
  if (view.mode === 'bars') {
    const phone = typeof matchMedia === 'function' && matchMedia('(max-width: 600px)').matches;
    if (phone && !getLoadedRanking()) tasks.push(loadRanking());
    else if (!phone && !getLoadedBarPlot()) tasks.push(loadBarPlot());
  }
  return tasks.length ? Promise.all(tasks) : null;
}
