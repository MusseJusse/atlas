import coreSnapshot from 'virtual:benchmarks-core';
import type { Model } from './data/schema';
import { filterReasoning } from './data/efforts';
import { defaultSelected } from './model-presentation';
import { metrics, type Metric } from './chart-definitions';

export const fetchedAt = coreSnapshot.fetchedAt;
const defaultSelectedSet = new Set<string>(defaultSelected);

type FullCatalog = {
  familyIds: readonly string[];
  familyMap: ReadonlyMap<string, { model: Model }>;
  visibleModels: (selected: string[], excluded: string[]) => Model[];
};

let fullCatalog: FullCatalog | null = null;
let catalogPromise: Promise<void> | null = null;
let catalogVersion = 0;
const listeners = new Set<() => void>();

export function registerFullCatalog(impl: FullCatalog) {
  if (fullCatalog) return;
  fullCatalog = impl;
  catalogVersion++;
  for (const listener of listeners) listener();
}

export function isFullCatalogLoaded() {
  return fullCatalog !== null;
}

export function needsFullCatalog(selected: readonly string[]) {
  return selected.some((id) => id !== '' && !defaultSelectedSet.has(id));
}

export function loadFullCatalog(): Promise<void> {
  if (fullCatalog) return Promise.resolve();
  if (!catalogPromise) {
    catalogPromise = import('./models').then(
      () => undefined,
      (error) => {
        catalogPromise = null;
        throw error;
      },
    );
  }
  return catalogPromise;
}

export function subscribeCatalog(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCatalogVersion() {
  return catalogVersion;
}

export function getFamilyIds(): readonly string[] {
  return fullCatalog ? fullCatalog.familyIds : defaultSelected;
}

const coreFamilies = new Map(coreSnapshot.models.map((model) => [model.family, model]));

/** The comparison list can render before the full catalogue loads. */
export function familyModel(id: string) {
  return fullCatalog?.familyMap.get(id)?.model ?? coreFamilies.get(id);
}

/** Null measurements stay absent from charts; they are never plotted as zero. */
export function visibleModelsFromStore(selected: string[], excluded: string[]): Model[] {
  if (fullCatalog) return fullCatalog.visibleModels(selected, excluded);
  const selectedFamilies = new Set(selected);
  return filterReasoning(
    coreSnapshot.models.filter((model) => selectedFamilies.has(model.family)),
    excluded,
  );
}

/** Keep configurations with a higher score than every better alternative for the metric. */
export function paretoFrontier<Row extends Model>(
  rows: Row[],
  metric: Metric,
  score: (row: Row) => number | null | undefined = (row) => row.intelligence,
) {
  const ordered = rows
    .filter((model) => model[metric] != null && score(model) != null)
    .toSorted(
      (a, b) =>
        (a[metric]! - b[metric]!) *
          (metrics[metric].higherIsBetter ? -1 : 1) ||
        score(b)! - score(a)!,
    );
  let best = -Infinity;
  return ordered.filter((model) => {
    if (score(model)! <= best) return false;
    best = score(model)!;
    return true;
  });
}
