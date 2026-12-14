import snapshot from 'virtual:benchmarks';
import type { Model } from './data/schema';
import { defaultSelected } from './default-selected';
import { format, formatModelValue, metrics } from './formatModel';

export const comparisonMetrics = ['tokens', 'cost', 'intelligence', 'speed', 'time'] as const;
export type ComparisonMetric = typeof comparisonMetrics[number];
export type Pair = readonly [Model, Model];

export function modelParam(model: Model) {
  return `${model.family}-${model.effort}`;
}

// Use only Intelligence Index configurations so every picker choice has real head-to-head data.
const measured = snapshot.models.filter((row) => row.intelligence !== null);
const byId = new Map(measured.map((row) => [row.id, row]));
const byParam = new Map(measured.map((row) => [modelParam(row), row]));
const families = new Map<string, Model[]>();
for (const model of measured.toSorted((a, b) => a.effortOrder - b.effortOrder)) {
  const rows = families.get(model.family);
  if (rows) rows.push(model);
  else families.set(model.family, [model]);
}

const effortOrders: Record<string, number> = {
  none: 0,
  'non-reasoning': 0,
  minimal: 10,
  low: 20,
  medium: 30,
  default: 35,
  high: 40,
  xhigh: 50,
  max: 60,
  persistent: 70,
};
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
  const targetOrder = typeof target === 'string' ? (effortOrders[target] ?? effortOrders.high!) : target.effortOrder;
  return pool.reduce((best, candidate) => {
    const bestGap = Math.abs(best.effortOrder - targetOrder);
    const candidateGap = Math.abs(candidate.effortOrder - targetOrder);
    if (candidateGap !== bestGap) return candidateGap < bestGap ? candidate : best;
    return candidate.effortOrder > best.effortOrder ? candidate : best;
  });
}

const priority = new Map(defaultSelected.map((family, i) => [family, i]));
const names = new Intl.Collator('en', { numeric: true });
function latestRelease(family: string) {
  return families.get(family)!.reduce((latest, row) => (row.released && row.released > latest ? row.released : latest), '');
}
export const choices = [...families.values()].map((rows) => rows[0]!).sort((a, b) =>
  (priority.get(a.family) ?? defaultSelected.length) - (priority.get(b.family) ?? defaultSelected.length) ||
  latestRelease(b.family).localeCompare(latestRelease(a.family)) ||
  names.compare(a.name, b.name),
);

const compactToken = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '');

export function matchesSearch(model: Model, query: string) {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return true;
  const haystack = `${model.name} ${model.labName}`;
  if (haystack.toLowerCase().includes(trimmed)) return true;
  const compactQuery = compactToken(trimmed);
  return compactQuery.length > 0 && compactToken(haystack).includes(compactQuery);
}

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

export function readPair(search: string): Pair {
  const params = new URLSearchParams(search);
  const explicitLeft = readSide(params.get('left'));
  const explicitRight = readSide(params.get('right'));
  const defaultLeft = byId.get('gpt-6-3-astra-high') ?? chooseEffort(choices[0]!, 'high');
  const defaultRight = byId.get('claude-fable-5-2-high') ?? chooseEffort(choices[1]!, 'high');
  if (explicitLeft && explicitRight) return [explicitLeft, explicitRight];
  const left = explicitLeft
    ?? (explicitRight?.family === defaultLeft.family ? defaultRight : defaultLeft);
  const right = explicitRight
    ?? (left.family === defaultRight.family
      ? chooseEffort(choices.find((model) => model.family !== left.family)!, 'high')
      : defaultRight);
  return [left, right];
}

export function writePairUrl(href: string, [left, right]: Pair) {
  const url = new URL(href);
  url.searchParams.set('left', modelParam(left));
  url.searchParams.set('right', modelParam(right));
  return url;
}

export function measurement(value: number, metric: ComparisonMetric, compact = false) {
  if (metric === 'tokens') return compact ? format(value, 'tokens', true) : Math.round(value).toLocaleString('en-US');
  return format(value, metric, compact);
}

export function modelMeasurement(model: Model, metric: ComparisonMetric, compact = false) {
  const value = model[metric];
  if (value === null) return 'Not measured';
  if (metric === 'tokens') return measurement(value, 'tokens', compact);
  return formatModelValue(model, metric, compact);
}

const ratioOneDecimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const ratioWhole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function advantage(metric: ComparisonMetric, left: number | null, right: number | null) {
  if (left === null || right === null) return { winner: null, text: '' };
  if (measurement(left, metric) === measurement(right, metric)) return { winner: null, text: 'Equal' };

  const higher = metrics[metric].higherIsBetter;
  const winner = (left > right) === higher ? 0 : 1;
  if (metric === 'intelligence') {
    const gap = Math.abs(Math.round(left * 10) - Math.round(right * 10)) / 10;
    return { winner, text: `${gap.toFixed(1)} pts` };
  }

  const lo = Math.min(left, right);
  const hi = Math.max(left, right);
  const suffix = metric === 'tokens' ? 'fewer' : metric === 'cost' ? 'less' : metric === 'time' ? 'less time' : 'faster';
  if (lo === 0) return { winner, text: higher ? 'Faster' : `100% ${suffix}` };

  const ratio = hi / lo;
  if (ratio >= 2) {
    const formatted = (ratio < 10 ? ratioOneDecimal : ratioWhole).format(ratio);
    return { winner, text: `${formatted}× ${suffix}` };
  }

  // Below 2×, express savings relative to the larger bill/duration and speedup relative to the slower model.
  const baseline = higher ? lo : hi;
  const percent = (hi - lo) / baseline * 100;
  const delta = percent < 0.1 ? '<0.1' : percent.toFixed(percent < 10 ? 1 : 0);
  return { winner, text: `${delta}% ${suffix}` };
}
