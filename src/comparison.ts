import snapshot from 'virtual:benchmarks';
import type { Model } from './data/schema';
import { defaultSelected } from './default-selected';
import { format, metrics } from './formatModel';

export const comparisonMetrics = ['tokens', 'cost', 'intelligence', 'speed'] as const;
export type ComparisonMetric = typeof comparisonMetrics[number];
export type Pair = readonly [Model, Model];

// Use only Intelligence Index data. Other workloads have their own per-task prices.
const measured = snapshot.models.filter((row) => comparisonMetrics.some((metric) => row[metric] !== null));
const byId = new Map(measured.map((row) => [row.id, row]));
const families = new Map<string, Model[]>();
for (const model of measured.toSorted((a, b) => a.effortOrder - b.effortOrder)) {
  const variants = families.get(model.family);
  if (variants) variants.push(model);
  else families.set(model.family, [model]);
}

export function variants(model: Model) {
  return families.get(model.family)!;
}

export function chooseEffort(model: Model, effort: string) {
  const rows = variants(model);
  return rows.find((row) => row.effort === effort) ?? rows.find((row) => row.effort === 'high') ?? rows[0]!;
}

const priority = new Map(defaultSelected.map((family, i) => [family, i]));
const names = new Intl.Collator('en', { numeric: true });
export const choices = [...families.values()].map((rows) => rows[0]!).sort((a, b) =>
  (priority.get(a.family) ?? defaultSelected.length) - (priority.get(b.family) ?? defaultSelected.length) ||
  names.compare(a.name, b.name),
);

function readSide(value: string | null, effort: string | null): Model | null {
  if (!value) return null;
  const byExactId = byId.get(value);
  if (byExactId) return effort ? chooseEffort(byExactId, effort) : byExactId;
  const rows = families.get(value);
  if (rows) return chooseEffort(rows[0]!, effort ?? 'high');
  return null;
}

export function readPair(search: string): Pair {
  const params = new URLSearchParams(search);
  const explicitLeft = readSide(params.get('left'), params.get('leftEffort'));
  const explicitRight = readSide(params.get('right'), params.get('rightEffort'));
  const defaultLeft = byId.get('gpt-6-3-astra-high') ?? chooseEffort(choices[0]!, 'high');
  const defaultRight = byId.get('claude-fable-5-2-high') ?? chooseEffort(choices[1]!, 'high');
  const left = explicitLeft
    ?? (explicitRight?.family === defaultLeft.family ? defaultRight : defaultLeft);
  const right = explicitRight ?? defaultRight;
  if (right.family !== left.family) return [left, right];
  return [left, chooseEffort(choices.find((model) => model.family !== left.family)!, 'high')];
}

export function writePairUrl(href: string, [left, right]: Pair) {
  const url = new URL(href);
  for (const key of ['left', 'leftEffort', 'right', 'rightEffort']) url.searchParams.delete(key);
  url.searchParams.set('left', left.family);
  url.searchParams.set('leftEffort', left.effort);
  url.searchParams.set('right', right.family);
  url.searchParams.set('rightEffort', right.effort);
  return url;
}

export function measurement(value: number, metric: ComparisonMetric) {
  if (metric === 'tokens') return Math.round(value).toLocaleString('en-US');
  if (metric === 'intelligence') return value.toFixed(2);
  return format(value, metric);
}

export function advantage(metric: ComparisonMetric, left: number | null, right: number | null) {
  if (left === null || right === null) return { winner: null, text: '' };
  if (measurement(left, metric) === measurement(right, metric)) return { winner: null, text: 'Equal' };

  const higher = metrics[metric].higherIsBetter;
  const winner = (left > right) === higher ? 0 : 1;
  const gap = Math.abs(left - right);
  if (metric === 'intelligence') return { winner, text: `${gap < 0.01 ? '<0.01' : gap.toFixed(2)} pts` };

  // Express savings relative to the larger bill, and speedup relative to the slower model.
  const baseline = higher ? Math.min(left, right) : Math.max(left, right);
  if (baseline === 0) return { winner, text: 'Faster' };
  const percent = gap / baseline * 100;
  const delta = percent < 0.1 ? '<0.1'
    : !higher && percent >= 99.5 && Math.min(left, right) > 0 ? '>99'
    : percent.toFixed(percent < 10 ? 1 : 0);
  const suffix = metric === 'tokens' ? 'fewer' : metric === 'cost' ? 'less' : 'faster';
  return { winner, text: `${delta}% ${suffix}` };
}
