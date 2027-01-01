import { defaultSelected } from './default-selected';
import { format, metrics } from './formatModel';
import { models, type Model } from './models';

export const comparisonMetrics = ['intelligence', 'cost', 'time', 'tokens'] as const;
export type ComparisonMetric = (typeof comparisonMetrics)[number];
export type Side = 0 | 1;
export type Pair = readonly [left: Model, right: Model];
type Advantage =
  | { kind: 'unknown' }
  | { kind: 'equal' }
  /** `gap` is the absolute difference and `text` the relative one shown between the two values. */
  | { kind: 'lead'; side: Side; gap: string; text: string };

export const modelParam = ({ family, effort }: Model) => `${family}-${effort}`;

// Only Intelligence index configurations, so every choice has real head-to-head data.
const measured = models.filter((row) => row.intelligence !== null).sort((a, b) => a.effortOrder - b.effortOrder);
const byFamily = Map.groupBy(measured, (row) => row.family);
const effortOrders = new Map(models.map((row) => [row.effort, row.effortOrder]));

export function variants(model: Model) {
  return byFamily.get(model.family) ?? [model];
}

/** The family's level closest to `order`, preferring the higher of two equally close ones. */
export function nearestEffort(rows: readonly Model[], order: number) {
  const gap = (row: Model) => Math.abs(row.effortOrder - order);
  return rows.toSorted((a, b) => gap(a) - gap(b) || b.effortOrder - a.effortOrder)[0];
}

const names = new Intl.Collator('en', { numeric: true });
const priority = ({ family }: Model) => (defaultSelected.includes(family) ? defaultSelected.indexOf(family) : defaultSelected.length);
/** One row per comparable family, the default models first and then the newest. */
export const choices = [...byFamily.values()].flatMap((rows) => rows.slice(0, 1)).sort((a, b) =>
  priority(a) - priority(b) || (b.released ?? '').localeCompare(a.released ?? '') || names.compare(a.name, b.name));

/** Read a family, `family-effort`, or model ID. A level without a score resolves to the nearest one that has it. */
function readSide(value: string) {
  const exact = measured.find((row) => modelParam(row) === value || row.id === value);
  if (exact) return exact;
  const effort = byFamily.has(value) ? undefined : [...effortOrders.keys()].find((effort) => value.endsWith(`-${effort}`));
  const rows = byFamily.get(effort ? value.slice(0, -effort.length - 1) : value);
  return rows && nearestEffort(rows, effortOrders.get(effort ?? 'high') ?? 0);
}

/** An unreadable side, or a right side equal to the left, becomes whichever default isn't already shown. */
export function readPair({ left, right }: { left: string; right: string }): Pair {
  const defaults = ['gpt-6-3-astra-high', 'claude-fable-5-2-high'].map(readSide);
  const [first = choices[0]!, second = choices[1]!] = defaults;
  const named = { left: readSide(left), right: readSide(right) };
  const leftModel = named.left ?? (named.right?.family === first.family ? second : first);
  const rightModel = named.right?.id === leftModel.id ? undefined : named.right;
  return [leftModel, rightModel ?? (leftModel.family === second.family ? first : second)];
}

export function pairHref([left, right]: Pair) {
  return `?page=compare&left=${encodeURIComponent(modelParam(left))}&right=${encodeURIComponent(modelParam(right))}`;
}

export function measurement(value: number | null, metric: ComparisonMetric) {
  return metric === 'tokens' && value !== null ? Math.round(value).toLocaleString('en-US') : format(value, metric);
}

export function advantage(metric: ComparisonMetric, [left, right]: readonly [number | null, number | null]): Advantage {
  if (left === null || right === null) return { kind: 'unknown' };
  if (measurement(left, metric) === measurement(right, metric)) return { kind: 'equal' };
  const side = (left > right) === metrics[metric].higherIsBetter ? 0 : 1;
  if (metric === 'intelligence') {
    // Subtract the two visible scores, even when the raw gap rounds differently.
    const gap = (Math.abs(Math.round(left * 10) - Math.round(right * 10)) / 10).toFixed(1);
    return { kind: 'lead', side, gap, text: `${gap} pts higher` };
  }
  const difference = Math.abs(left - right);
  const percent = (difference / Math.max(left, right)) * 100;
  const rounded = percent < 0.1 ? '<0.1' : percent >= 99.5 && percent < 100 ? '>99' : percent.toFixed(percent < 10 ? 1 : 0);
  return {
    kind: 'lead',
    side,
    gap: metric === 'cost' && difference < 0.001 ? 'under $0.001' : measurement(difference, metric),
    text: `${rounded}% ${metric === 'tokens' ? 'fewer' : 'less'}`,
  };
}
