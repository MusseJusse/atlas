import type { Model } from './data/schema.ts';

export const metrics = {
  intelligence: { label: 'Intelligence index', higherIsBetter: true },
  cost: { label: 'Cost per task', higherIsBetter: false },
  time: { label: 'Time per task', higherIsBetter: false },
  tokens: { label: 'Tokens per task', higherIsBetter: false },
  tokensTotal: { label: 'Total tokens', higherIsBetter: false },
} as const;
export type Metric = keyof typeof metrics;
/** What a model spends to reach its score. Lower is always better. */
export type ResourceMetric = Exclude<Metric, 'intelligence'>;

/** Drops the "Claude " prefix that chart labels never show. */
export function shortName({ name }: { name: string }) {
  // "Claude 4.5 Haiku" keeps its prefix, so a short name never starts with a number that reads as a value.
  return name.replace(/^Claude (?=[A-Za-z])/, '');
}

/** Effort labels are lowercase mid-sentence and take a capital on a line of their own. */
export function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function metricLabel(model: Model, metric: Metric) {
  if (metric !== 'cost') return metrics[metric].label;
  switch (model.taskPricing?.basis) {
    case 'subscription': return 'Estimated subscription cost per task';
    case 'api-fallback': return 'Cost per task (API fallback)';
    case undefined: return 'Cost per task (API)';
  }
}

// Intl construction dominates repeated chart formatting. There are only a few precision pairs.
const numberFormats = new Map<string, Intl.NumberFormat>();
function formatNumber(value: number, minimumFractionDigits: number, maximumFractionDigits: number) {
  const key = `${minimumFractionDigits}-${maximumFractionDigits}`;
  const formatter = numberFormats.get(key) ?? new Intl.NumberFormat('en-US', { minimumFractionDigits, maximumFractionDigits });
  numberFormats.set(key, formatter);
  return formatter.format(value);
}

/** The largest unit the value reaches once rounded, so 999,960 reads 1M rather than 1000k. */
function scaled(value: number, digits: number, units: readonly (readonly [size: number, suffix: string])[]) {
  const [size, suffix] = units.find(([size], index) => {
    const smaller = units[index + 1]?.[0] ?? size;
    return +(value / smaller).toFixed(digits) * smaller >= size;
  }) ?? units.at(-1)!;
  return `${+(value / size).toFixed(digits)}${suffix}`;
}
const countUnits = [[1e9, 'B'], [1e6, 'M'], [1e3, 'k'], [1, '']] as const;

export function formatDuration(value: number, compact = false) {
  const seconds = Math.round(value);
  if (seconds < 60) return `${seconds}s`;
  if (compact) return scaled(value, 1, [[3600, 'h'], [60, 'm']]);
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function format(value: number | null, metric: Metric, compact = false): string {
  if (value === null) return 'Not measured';
  switch (metric) {
    case 'time': return formatDuration(value, compact);
    case 'cost': {
      // Costs below a tenth of a cent need more places, or they read as free and neighbouring ticks look the same.
      const places = value > 0 && value < 0.001 ? Math.ceil(-Math.log10(value)) + 1 : value < 1 ? 3 : 2;
      return `$${formatNumber(value, compact ? 0 : 2, places)}`;
    }
    // Scores keep one decimal, so 57.0 lines up with 56.4 in a ranking.
    case 'intelligence': return formatNumber(value, compact ? 0 : 1, 1);
    case 'tokens':
    case 'tokensTotal': return scaled(value, compact ? 0 : 1, countUnits);
  }
}

/** Axis ticks are already round, so print them exactly. Rounding would give a half step its neighbour's label. */
export function formatTick(value: number, metric: Metric) {
  if (metric === 'time') return formatDuration(value, true);
  const [size, suffix] = countUnits.find(([size]) => value >= size) ?? [1, ''];
  // Six digits drop floating point noise such as 0.30000000000000004.
  return `${metric === 'cost' ? '$' : ''}${+(value / size).toPrecision(6)}${suffix}`;
}

export function formatModelValue(model: Model, metric: Metric, compact = false) {
  return format(model[metric], metric, compact);
}
