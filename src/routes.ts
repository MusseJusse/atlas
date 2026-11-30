import type { ComponentType } from 'react';

let changelogComponent: ComponentType | null = null;
let efficiencyComponent: ComponentType | null = null;
let vibesComponent: ComponentType | null = null;

let changelogPromise: Promise<{ Changelog: ComponentType }> | null = null;
let efficiencyPromise: Promise<{ Efficiency: ComponentType }> | null = null;
let vibesPromise: Promise<{ Vibes: ComponentType }> | null = null;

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
