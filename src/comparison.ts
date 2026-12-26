import snapshot from 'virtual:benchmarks';
import type { Model } from './data/schema';
import { defaultSelected } from './default-selected';
import { format, metrics } from './formatModel';
import { hasCompareQueryParams, type SavedComparePair } from './preferences';

export const comparisonMetrics = ['intelligence', 'cost', 'time', 'tokens'] as const;
export type ComparisonMetric = typeof comparisonMetrics[number];
export type Pair = readonly [Model, Model];

export function modelParam(model: Model) {
  return `${model.family}-${model.effort}`;
}

// Use only Intelligence Index configurations so every picker choice has real head-to-head data.
const measured = snapshot.models.filter((row) => row.intelligence !== null);
const byId = new Map(measured.map((row) => [row.id, row]));
const byParam = new Map(measured.map((row) => [modelParam(row), row]));
const families = Map.groupBy(
  measured.toSorted((a, b) => a.effortOrder - b.effortOrder),
  (model) => model.family,
);

const effortOrders = new Map(snapshot.models.map((row) => [row.effort, row.effortOrder]));
const trailingEffort = /-(non-reasoning|none|minimal|low|medium|default|high|xhigh|max|persistent)$/;

export function variants(model: Model) {
  return families.get(model.family)!;
}

export function chooseEffort(model: Model, target: Model | string, avoidId?: string) {
  const rows = variants(model);
  const pool = avoidId && rows.length > 1 ? rows.filter((row) => row.id !== avoidId) : rows;
  const targetEffort = typeof target === 'string' ? (target === 'non-reasoning' ? 'none' : target) : target.effort;
  const exact = pool.find((row) => row.effort === targetEffort);
  if (exact) return exact;
  const targetOrder = typeof target === 'string' ? (effortOrders.get(targetEffort) ?? effortOrders.get('high')!) : target.effortOrder;
  return pool.reduce((best, candidate) => {
    const bestGap = Math.abs(best.effortOrder - targetOrder);
    const candidateGap = Math.abs(candidate.effortOrder - targetOrder);
    if (candidateGap !== bestGap) return candidateGap < bestGap ? candidate : best;
    return candidate.effortOrder > best.effortOrder ? candidate : best;
  });
}

const priority = new Map(defaultSelected.map((family, i) => [family, i]));
const names = new Intl.Collator('en', { numeric: true });
export const choices = [...families.values()].map((rows) => rows[0]!).sort((a, b) =>
  (priority.get(a.family) ?? defaultSelected.length) - (priority.get(b.family) ?? defaultSelected.length) ||
  (b.released ?? '').localeCompare(a.released ?? '') ||
  names.compare(a.name, b.name),
);

function readSide(value: string | null): Model | null {
  if (!value) return null;
  const direct = byParam.get(value) ?? byId.get(value);
  if (direct) return direct;
  const rows = families.get(value);
  if (rows) return chooseEffort(rows[0]!, 'high');
  const match = trailingEffort.exec(value);
  if (match) {
    const familyRows = families.get(value.slice(0, match.index));
    if (familyRows) return chooseEffort(familyRows[0]!, match[1]!);
  }
  return null;
}

export function readPair(search: string, saved?: SavedComparePair): Pair {
  const params = new URLSearchParams(search);
  const useSaved = saved !== undefined && !hasCompareQueryParams(search);
  const explicitLeft = readSide(useSaved ? saved.left : params.get('left'));
  const rawRight = readSide(useSaved ? saved.right : params.get('right'));
  const explicitRight = useSaved && explicitLeft && rawRight && rawRight.id === explicitLeft.id ? null : rawRight;
  const defaultLeft = byId.get('gpt-6-3-astra-high') ?? chooseEffort(choices[0]!, 'high');
  const defaultRight = byId.get('claude-fable-5-2-high') ?? chooseEffort(choices[1]!, 'high');
  const left = explicitLeft
    ?? (explicitRight?.family === defaultLeft.family ? defaultRight : defaultLeft);
  const right = explicitRight
    ?? (left.family === defaultRight.family ? defaultLeft : defaultRight);
  return [left, right];
}

export function writePairUrl(href: string, [left, right]: Pair) {
  const url = new URL(href);
  url.searchParams.set('left', modelParam(left));
  url.searchParams.set('right', modelParam(right));
  return url;
}

export function measurement(value: number | null, metric: ComparisonMetric) {
  if (metric === 'tokens' && value !== null) return Math.round(value).toLocaleString('en-US');
  return format(value, metric);
}

export function costGap(left: number, right: number) {
  const gap = Math.abs(left - right);
  return gap < 0.001 ? 'under $0.001' : format(gap, 'cost');
}

// Use the same precision as the two visible scores, even when the raw gap rounds differently.
export function scoreGap(left: number, right: number) {
  return (Math.abs(Math.round(left * 10) - Math.round(right * 10)) / 10).toFixed(1);
}

export function advantage(metric: ComparisonMetric, left: number | null, right: number | null) {
  if (left === null || right === null) return { winner: null, text: '' };
  if (measurement(left, metric) === measurement(right, metric)) return { winner: null, text: 'Equal' };

  const winner: 0 | 1 = (left > right) === metrics[metric].higherIsBetter ? 0 : 1;
  if (metric === 'intelligence') return { winner, text: `${scoreGap(left, right)} pts higher` };

  const percent = Math.abs(left - right) / Math.max(left, right) * 100;
  const suffix = metric === 'tokens' ? 'fewer' : 'less';
  if (Math.min(left, right) > 0 && percent >= 99.5) return { winner, text: `>99% ${suffix}` };
  const delta = percent < 0.1 ? '<0.1' : percent.toFixed(percent < 10 ? 1 : 0);
  return { winner, text: `${delta}% ${suffix}` };
}
