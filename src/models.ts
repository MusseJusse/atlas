import snapshot from 'virtual:benchmarks';
import type { Model } from './data/schema';
import { speedEndpoints } from './data/speed-endpoints';
import { codingAgents } from './data/coding-agents';
import { cyberModels } from './data/cyber-index';
import { filterReasoning } from './data/efforts';
import { registerFullCatalog } from './catalog-store';
import './extra-colors';
export type { Model } from './data/schema';
export { paretoFrontier } from './catalog-store';
export { barGroups } from './charts/bar-groups';
export { views, type Metric, type View, type ViewId } from './chart-definitions';
export type Family = { family: string; model: Model; variants: Model[] };

export const models: Model[] = snapshot.models;
const allModels: Model[] = [...models, ...speedEndpoints];
const endpointParents = new Map(
  speedEndpoints.map((endpoint) => [endpoint.family, endpoint.parentFamily]),
);
export const fetchedAt = snapshot.fetchedAt;
export { efforts } from './data/efforts';

const byFamily = new Map<string, Model[]>();
for (const model of allModels) {
  const variants = byFamily.get(model.family) ?? [];
  variants.push(model);
  byFamily.set(model.family, variants);
}
const allFamilies: Family[] = [...byFamily].map(([family, variants]) => ({
  family,
  model: variants.toSorted((a, b) => b.effortOrder - a.effortOrder)[0]!,
  variants: variants.toSorted((a, b) => a.effortOrder - b.effortOrder),
}));
const trustedCyberByFamily = new Map(
  cyberModels
    .filter((model) => model.cyber?.trustedAccess)
    .map((model) => [model.family, model]),
);
// Endpoint bars follow their parent model's selection, so the picker has one control per model.
export const families = [
  ...allFamilies.filter(({ family }) => !endpointParents.has(family)).map((family) => {
    const trusted = trustedCyberByFamily.get(family.family);
    return trusted ? { ...family, model: { ...family.model, name: trusted.name } } : family;
  }),
  ...new Map([...codingAgents, ...cyberModels]
    .filter((model) => !byFamily.has(model.family))
    .map((model) => [model.family, { family: model.family, model, variants: [model] }])).values(),
];
export const familyMap = new Map(families.map((family) => [family.family, family]));
/** Null measurements stay absent from charts; they are never plotted as zero. */
export function visibleModels(selected: string[], excluded: string[]) {
  const selectedFamilies = new Set(selected);
  return filterReasoning(allModels.filter((model) =>
    selectedFamilies.has(endpointParents.get(model.family) ?? model.family)), excluded);
}

registerFullCatalog({
  familyMap,
  familyIds: families.map((family) => family.family),
  visibleModels,
});
