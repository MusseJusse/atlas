import { defaultSelected } from './default-selected';
import type { ResourceMetric } from './formatModel';
import { notableFamilies, searchRank } from './model-presentation';
import { families, familyMap, type Family, type Model } from './models';

/** What the model picker is narrowed to. */
export type Filter = { query: string; selectedOnly: boolean; lab: string | null; browse: boolean; open: boolean; older: boolean };
export const noFilter: Filter = { query: '', selectedOnly: false, lab: null, browse: false, open: false, older: false };

const listed = (ids: readonly string[]) => ids.flatMap((id) => familyMap.get(id) ?? []);
const curated = [
  { name: 'Frontier', items: listed(defaultSelected) },
  { name: 'Notable', items: listed(notableFamilies) },
];
const measured = (family: Family) => family.variants.some((model) => model.intelligence !== null);
const byRelease = (a: Family, b: Family) => (b.model.released ?? '').localeCompare(a.model.released ?? '');

const curatedFamilies = [...new Set(curated.flatMap((section) => section.items))];
const others = families
  .filter((family) => !curatedFamilies.includes(family))
  .sort((a, b) => a.model.labName.localeCompare(b.model.labName) || Number(measured(b)) - Number(measured(a)) || byRelease(a, b));

/** Labs with a curated model, then the other labs with at least three measured ones. */
export const labFilters = [...new Map([
  ...curatedFamilies,
  ...[...Map.groupBy(others.filter(measured), (family) => family.model.lab).values()]
    .filter((rows) => rows.length >= 3)
    .sort((a, b) => b.length - a.length)
    .flat(),
].map(({ model }) => [model.lab, model.labName]))].map(([lab, name]) => ({ lab, name }));

/** The picker's sections. `kept` holds selected families, plus those turned off since the picker opened. */
export function filterSections({ query, selectedOnly, lab, browse, open, older }: Filter, kept: ReadonlySet<string>) {
  const isKept = (family: Family) => kept.has(family.family);
  const shown = (family: Family) => (!lab || family.model.lab === lab) && (!selectedOnly || isKept(family));
  if (query.trim()) {
    const items = families
      .flatMap((family) => ({ family, rank: searchRank(family.model, query) ?? Infinity }))
      .filter(({ family, rank }) => rank < Infinity && shown(family))
      .sort((a, b) => a.rank - b.rank || byRelease(a.family, b.family))
      .map(({ family }) => family);
    return [{ name: 'Results', items }];
  }
  if (selectedOnly || lab) {
    const labName = labFilters.find((filter) => filter.lab === lab)?.name;
    return [{ name: [selectedOnly && 'Selected', labName].filter(Boolean).join(' · '), items: [...curatedFamilies, ...others].filter(shown) }];
  }
  const items = others.filter((family) => isKept(family) || (browse && (open || !family.model.open) && (older || !family.model.deprecated)));
  return browse || items.length ? [...curated, { name: 'Other', items }] : curated;
}

/** The configuration a picker row quotes: the highest visible level with both numbers, else the closest to that. */
export function representative(variants: readonly Model[], visible: readonly Model[], metric: ResourceMetric) {
  const candidates = [...visible.toReversed(), ...variants.toReversed()];
  return candidates.find((row) => row.intelligence !== null && row[metric] !== null)
    ?? candidates.find((row) => row.intelligence !== null || row[metric] !== null);
}
