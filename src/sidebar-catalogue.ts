import { families, familyMap, type Family, type Model } from './models';
import { frontierFamilies, notableFamilies, searchRank } from './model-presentation';
import { filterReasoning } from './data/efforts';
import { format, type Metric } from './formatModel';
import { subscriptionRowsFromStore, type PricingSettings } from './pricing-store';

export function searchFamilies(query: string) {
  return families
    .flatMap((item) => {
      const rank = searchRank(item.model, query);
      return rank === null ? [] : [{ item, rank }];
    })
    .sort((a, b) =>
      a.rank - b.rank ||
      (b.item.model.released ?? '').localeCompare(a.item.model.released ?? '') ||
      a.item.family.localeCompare(b.item.family),
    )
    .map(({ item }) => item);
}

function ordered(ids: string[]) {
  return ids.flatMap((id) => {
    const family = familyMap.get(id);
    return family ? [family] : [];
  });
}

export const curatedSections = [
  { name: 'Frontier', items: ordered(frontierFamilies) },
  { name: 'Notable', items: ordered(notableFamilies) },
];

const curatedIds = new Set([...frontierFamilies, ...notableFamilies]);
const curatedOrdered = curatedSections.flatMap((section) => section.items);
const otherFamilies = families
  .filter((family) => !curatedIds.has(family.family))
  .toSorted(
    (a, b) =>
      a.model.labName.localeCompare(b.model.labName) ||
      (b.model.released ?? '').localeCompare(a.model.released ?? ''),
  );

export function selectedOtherFamilies(selected: ReadonlySet<string>) {
  return otherFamilies.filter((family) => selected.has(family.family));
}

export function browseFamilies(selected: ReadonlySet<string>, showOpen: boolean, showOlder: boolean) {
  return otherFamilies.filter(
    (family) =>
      selected.has(family.family) ||
      ((showOpen || !family.model.open) && (showOlder || !family.model.deprecated)),
  );
}

/** Selected families in familiar picker order: Frontier, Notable, then Other. */
export function selectedFamilies(selected: ReadonlySet<string>) {
  return [
    ...curatedOrdered.filter((family) => selected.has(family.family)),
    ...selectedOtherFamilies(selected),
  ];
}

const hasIntelligence = (family: Family) => family.variants.some((variant) => variant.intelligence !== null);

/** Curated providers first, then other labs with at least 3 Intelligence-measured families. */
export const providerFilters: readonly { lab: string; labName: string }[] = (() => {
  const seen = new Set<string>();
  const list: { lab: string; labName: string }[] = [];
  const add = (lab: string, labName: string) => {
    if (seen.has(lab)) return;
    seen.add(lab);
    list.push({ lab, labName });
  };
  for (const family of curatedOrdered) add(family.model.lab, family.model.labName);
  const measuredCounts = new Map<string, { lab: string; labName: string; count: number }>();
  for (const family of families) {
    if (seen.has(family.model.lab) || !hasIntelligence(family)) continue;
    const entry = measuredCounts.get(family.model.lab);
    if (entry) entry.count++;
    else measuredCounts.set(family.model.lab, { lab: family.model.lab, labName: family.model.labName, count: 1 });
  }
  const extra = [...measuredCounts.values()]
    .filter((entry) => entry.count >= 3)
    .sort((a, b) => b.count - a.count || a.labName.localeCompare(b.labName));
  for (const { lab, labName } of extra) add(lab, labName);
  return list;
})();

const familiesByLab = Map.groupBy(families, (family) => family.model.lab);

/** All families for a provider, measured models first and newest releases ahead of older ones. */
export function labFamilies(lab: string): Family[] {
  const items = familiesByLab.get(lab);
  if (!items) return [];
  return items.toSorted(
    (a, b) =>
      Number(hasIntelligence(b)) - Number(hasIntelligence(a)) ||
      (b.model.released ?? '').localeCompare(a.model.released ?? '') ||
      a.family.localeCompare(b.family),
  );
}

export type FamilyPreview = {
  score: string | null;
  value: string | null;
  metric: Metric;
  model: Model;
};

function pickRepresentative(rows: readonly Model[], metric: Metric): Model | null {
  let scoreOnly: Model | null = null;
  let valueOnly: Model | null = null;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]!;
    const hasScore = row.intelligence !== null;
    const hasValue = row[metric] !== null && row[metric] !== undefined;
    if (hasScore && hasValue) return row;
    if (hasScore && !scoreOnly) scoreOnly = row;
    if (hasValue && !valueOnly) valueOnly = row;
  }
  return scoreOnly ?? valueOnly;
}

/** Compact inline score and active-metric preview for a model picker row. */
export function familyPreview(
  family: Family,
  metric: Metric,
  settings: PricingSettings & { excluded: string[] },
  subscription: boolean,
): FamilyPreview | null {
  const previewMetric: Metric = metric === 'intelligence' ? 'cost' : metric;
  const price = (rows: Model[]) => (subscription && previewMetric === 'cost' ? subscriptionRowsFromStore(rows, settings) : rows);
  const filtered = filterReasoning(family.variants, settings.excluded);
  const row = pickRepresentative(price(filtered), previewMetric)
    ?? pickRepresentative(price(family.variants), previewMetric);
  if (!row) return null;
  const score = row.intelligence !== null ? format(row.intelligence, 'intelligence') : null;
  const rawValue = row[previewMetric] ?? null;
  const value = rawValue !== null ? format(rawValue, previewMetric, previewMetric !== 'cost') : null;
  if (!score && !value) return null;
  return { score, value, metric: previewMetric, model: row };
}
