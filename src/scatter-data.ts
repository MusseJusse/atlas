import type { Metric, Model } from './models';

/** Share the scale's eligible measurements across every part of the scatter chart. */
export function scatterRows(rows: Model[], metric: Metric, linear: boolean) {
  return rows.filter((row) => {
    const value = row[metric];
    return value != null && row.intelligence != null && (linear || value > 0);
  });
}

/** Takes non-empty scatterRows output. Keeps an all-zero linear selection at the origin with a usable axis. */
export function scatterDomain(rows: Model[], metric: Metric, linear: boolean): [number, number] {
  const values = rows.map((row) => row[metric]!);
  const max = Math.max(...values);
  return linear ? [0, max === 0 ? 1 : max * 1.08] : [Math.min(...values) * 0.7, max * 1.08];
}
