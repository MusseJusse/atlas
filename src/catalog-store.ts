import coreSnapshot from 'virtual:benchmarks-core';
import type { Model } from './data/schema';
import { lateStore } from './lazy';
import { defaultSelected } from './default-selected';
import { metrics, type Metric } from './chart-definitions';

export const fetchedAt = coreSnapshot.fetchedAt;

type FullCatalog = {
  familyIds: readonly string[];
  visibleModels: (selected: string[], excluded: string[]) => Model[];
};

export const catalogStore = lateStore<FullCatalog>();

export function getFamilyIds(): readonly string[] {
  return catalogStore.get()?.familyIds ?? defaultSelected;
}

/** Configurations of the selected families. */
export function visibleModelsFromStore(selected: string[]): Model[] {
  const fullCatalog = catalogStore.get();
  if (fullCatalog) return fullCatalog.visibleModels(selected, []);
  const selectedFamilies = new Set(selected);
  return coreSnapshot.models.filter((model) => selectedFamilies.has(model.family));
}

/** Keep configurations with a higher score than every better alternative for the metric. */
export function paretoFrontier<Row extends Model>(rows: Row[], metric: Metric) {
  const ordered = rows
    .filter((model) => model[metric] != null && model.intelligence != null)
    .toSorted(
      (a, b) =>
        (a[metric]! - b[metric]!) *
          (metrics[metric].higherIsBetter ? -1 : 1) ||
        b.intelligence! - a.intelligence!,
    );
  let best = -Infinity;
  return ordered.filter((model) => {
    if (model.intelligence! <= best) return false;
    best = model.intelligence!;
    return true;
  });
}
