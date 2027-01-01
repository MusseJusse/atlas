import { measureRows, measureScatterRows, type MeasuredRow } from './charts/scatter-geometry';
import { filterReasoning } from './data/efforts';
import type { Model } from './data/schema';
import type { View } from './views';

/** The rows a chart can plot. Excluding levels comes last, so Max stays when no other level has a measurement here. */
export function chartRows(rows: readonly Model[], { mode, metric }: Pick<View, 'mode' | 'metric'>, { linear, excluded }: { linear: boolean; excluded: readonly string[] }): MeasuredRow[] {
  return filterReasoning(mode === 'scatter' ? measureScatterRows(rows, metric, linear) : measureRows(rows, metric), excluded);
}
