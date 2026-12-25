import type { Model } from '../data/schema';
import type { Metric } from '../chart-definitions';

export function barGroups<Row extends Model>(
  rows: Row[],
  metric: Metric,
  grouped: boolean,
  descending: boolean,
  sortBy: 'minimum' | 'maximum' = 'maximum',
) {
  const measured = rows.filter((row) => row[metric] != null);
  const groups = Map.groupBy(measured, (row) => (grouped ? row.family : row.id));
  return [...groups]
    .map(([id, variants]) => ({
      id,
      rows: variants.toSorted((a, b) => a.effortOrder - b.effortOrder),
      minimum: Math.min(...variants.map((model) => model[metric]!)),
      maximum: Math.max(...variants.map((model) => model[metric]!)),
    }))
    .sort((a, b) => (a[sortBy] - b[sortBy]) * (descending ? -1 : 1));
}
