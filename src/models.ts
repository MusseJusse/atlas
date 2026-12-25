import snapshot from 'virtual:benchmarks';
import type { Model } from './data/schema';
import { filterReasoning } from './data/efforts';
import { catalogStore } from './catalog-store';
import './extra-colors';
export type { Model } from './data/schema';
export { paretoFrontier } from './catalog-store';
export { barGroups } from './charts/bar-groups';
export { views, type Metric, type View, type ViewId } from './chart-definitions';
export type Family = { family: string; model: Model; variants: Model[] };

export const models: Model[] = snapshot.models;
export const fetchedAt = snapshot.fetchedAt;
export { efforts } from './data/efforts';

const byFamily = Map.groupBy(models, (model) => model.family);
export const families: Family[] = [...byFamily].map(([family, variants]) => ({
  family,
  model: variants.toSorted((a, b) => b.effortOrder - a.effortOrder)[0]!,
  variants: variants.toSorted((a, b) => a.effortOrder - b.effortOrder),
}));
export const familyMap = new Map(families.map((family) => [family.family, family]));
/** Configurations and endpoints of the selected families, minus the excluded reasoning groups. */
export function visibleModels(selected: string[], excluded: string[]) {
  const selectedFamilies = new Set(selected);
  return filterReasoning(models.filter((model) => selectedFamilies.has(model.family)), excluded);
}

catalogStore.register({
  familyIds: families.map((family) => family.family),
  visibleModels,
});
