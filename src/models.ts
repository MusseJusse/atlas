import snapshot from 'virtual:benchmarks';
import type { Metric } from './formatModel';
import type { Model } from './data/schema';

export type { Model } from './data/schema';
export type Family = { family: string; model: Model; variants: Model[] };

export const { models, fetchedAt } = snapshot;

/** Each family with its reasoning levels in ascending order. `model` is the highest level. */
export const families: Family[] = [...Map.groupBy(models, (model) => model.family)].map(([family, rows]) => {
  const variants = rows.toSorted((a, b) => a.effortOrder - b.effortOrder);
  return { family, model: variants.at(-1)!, variants };
});
export const familyMap = new Map(families.map((family) => [family.family, family]));
export const familyIds = [...familyMap.keys()];

export function selectedModels(selected: readonly string[]) {
  const families = new Set(selected);
  return models.filter((model) => families.has(model.family));
}

/** Keep configurations that score higher than every cheaper alternative for the metric. */
export function paretoFrontier<Row extends Model>(rows: readonly Row[], metric: Metric) {
  let best = -Infinity;
  return rows
    .filter((row) => row[metric] !== null && row.intelligence !== null)
    .sort((a, b) => a[metric]! - b[metric]! || b.intelligence! - a.intelligence!)
    .filter((row) => {
      const leads = row.intelligence! > best;
      best = Math.max(best, row.intelligence!);
      return leads;
    });
}
