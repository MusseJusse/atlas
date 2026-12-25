import type { Model } from './data/schema.ts';

type Measurement = {
  [Key in keyof Model]-?: NonNullable<Model[Key]> extends number ? Key : never;
}[keyof Model];

export const metrics = {
  cost: { label: 'Cost per task', unit: 'USD', higherIsBetter: false },
  intelligence: { label: 'Intelligence index', unit: 'Intelligence index', higherIsBetter: true },
  time: { label: 'Time per task', unit: 'Output generation time', higherIsBetter: false },
  tokens: { label: 'Tokens per task', unit: 'output tokens', higherIsBetter: false },
  tokensTotal: { label: 'Total tokens', unit: 'Output tokens, full index run', higherIsBetter: false },
  costTotal: { label: 'Total cost', unit: 'USD, full index run', higherIsBetter: false },
  speed: { label: 'Output speed', unit: 'output tokens/s', higherIsBetter: true },
} as const satisfies Partial<Record<Measurement, {
  label: string;
  unit: string;
  higherIsBetter: boolean;
}>>;
export type Metric = keyof typeof metrics;

/** Drops the "Claude " prefix that chart labels never show. Takes any named record, such as a changelog entry. */
export function shortName({ name }: { name: string }) {
  // "Claude 4.5 Haiku" keeps its prefix, so a short name never starts with a number that reads as a value.
  return name.replace(/^Claude (?=[A-Za-z])/, '');
}

// Intl construction dominates repeated chart formatting. There are only a few precision pairs.
const numberFormats = new Map<number, Intl.NumberFormat>();
function formatNumber(value: number, maximumFractionDigits: number, minimumFractionDigits = 0) {
  const key = maximumFractionDigits * 10 + minimumFractionDigits;
  let formatter = numberFormats.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', { maximumFractionDigits, minimumFractionDigits });
    numberFormats.set(key, formatter);
  }
  return formatter.format(value);
}

export function format(
  value: number | null,
  metric: Metric,
  compact = false,
): string {
  if (value === null) return 'Not measured';
  if (metric === 'time') {
    const seconds = Math.round(value);
    if (compact) {
      const minutes = +(value / 60).toFixed(1);
      return seconds < 60 ? `${seconds}s` : minutes < 60 ? `${minutes}m` : `${+(value / 3600).toFixed(1)}h`;
    }
    return seconds < 60
      ? `${seconds}s`
      : seconds < 3600
        ? `${Math.floor(seconds / 60)}m ${seconds % 60}s`
        : `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  }
  if (metric === 'cost' || metric === 'costTotal') {
    if (compact && value >= 1000) return `$${+(value / 1000).toFixed(1)}k`;
    return (
      '$' +
      formatNumber(
        value,
        // Costs below a tenth of a cent need more places, or they read as free and neighbouring ticks look the same.
        metric === 'costTotal' ? 0 : value > 0 && value < 0.001 ? Math.ceil(-Math.log10(value)) + 1 : value < 1 ? 3 : 2,
        metric === 'cost' && !compact ? 2 : 0,
      )
    );
  }
  // Round before picking the unit, so 999,600 reads 1M rather than 1000k.
  const digits = compact ? 0 : 1;
  if (+value.toFixed(digits) >= 1000) {
    const inThousands = +(value / 1e3).toFixed(digits);
    const inMillions = +(value / 1e6).toFixed(digits);
    return inThousands < 1000 ? `${inThousands}k` : inMillions < 1000 ? `${inMillions}M` : `${+(value / 1e9).toFixed(digits)}B`;
  }
  // Score values keep one decimal, so 57.0 lines up with 56.4 in a ranking; axis ticks stay whole.
  const score = metric === 'intelligence';
  return formatNumber(value, score || !compact ? 1 : 0, score && !compact ? 1 : 0);
}

/** Axis ticks are already round, so print them exactly. Rounding would give a half step its neighbour's label. */
export function formatTick(value: number, metric: Metric) {
  if (metric === 'time') return format(value, metric, true);
  const [size, suffix] =
    value >= 1e9 ? [1e9, 'B'] as const
    : value >= 1e6 ? [1e6, 'M'] as const
    : value >= 1e3 ? [1e3, 'k'] as const
    : [1, ''] as const;
  // Six digits drop floating point noise such as 0.30000000000000004.
  return `${metric === 'cost' || metric === 'costTotal' ? '$' : ''}${+(value / size).toPrecision(6)}${suffix}`;
}

/** Distinguish local estimates wherever model measurements appear. */
export function formatModelValue(model: Model, metric: Metric, compact = false) {
  const value = format(model[metric] ?? null, metric, compact);
  return metric === 'time' && model.time !== null && model.timeEstimate ? `~${value}` : value;
}
