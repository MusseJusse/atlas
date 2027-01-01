import type { Model } from '../data/schema';
import type { Metric } from '../formatModel';
import { paretoFrontier } from '../models';
import { axisTicks, linearScale, logScale, niceDomain, roundTicks, spacedLabels } from '../scales';

export type MeasuredRow = Model & { value: number };
export type ScatterRow = MeasuredRow & { score: number };
export type ScatterPoint = { row: ScatterRow; x: number; y: number };

/** Rows with a measurement for the metric, as an explicit number. */
export function measureRows(rows: readonly Model[], metric: Metric): MeasuredRow[] {
  return rows.flatMap((row) => (row[metric] === null ? [] : [{ ...row, value: row[metric] }]));
}

/** Rows measured on both axes. A log axis has no place for zero. */
export function measureScatterRows(rows: readonly Model[], metric: Metric, linear: boolean): ScatterRow[] {
  return measureRows(rows, metric).flatMap((row) =>
    row.intelligence === null || (!linear && row.value <= 0) ? [] : [{ ...row, score: row.intelligence }]);
}

export const scoreTableWidth = 284;
export const scoreHeaderHeight = 38;

export function scatterGeometry(
  rows: readonly ScatterRow[],
  { metric, width, height, table, linear }: { metric: Metric; width: number; height: number; table: boolean; linear: boolean },
) {
  const narrow = width < 600;
  // The score table sits beside wide plots, with room for the elbows, and below narrow ones.
  const stacked = !table || width < 812;
  const left = narrow ? 46 : 64;
  const right = width - (stacked ? 24 : scoreTableWidth + 76);
  const top = narrow ? 18 : 30;
  const bottom = Math.max(130, height - 60);

  const values = rows.map((row) => row.value);
  const high = (Math.max(...values) || 1) * 1.08;
  const x = linear ? linearScale(niceDomain([0, high]), [left, right]) : logScale([Math.min(...values) * 0.7, high], [left, right]);
  const scores = rows.map((row) => row.score);
  const y = linearScale([
    Math.max(0, Math.floor((Math.min(30, ...scores) - 4) / 10) * 10),
    Math.ceil((Math.max(50, ...scores) + 2) / 5) * 5,
  ], [bottom, top]);

  const frontier = paretoFrontier(rows, metric);
  const series = [...Map.groupBy(rows, (row) => row.family)].map(([family, list]) => {
    const levels = list.toSorted((a, b) => a.effortOrder - b.effortOrder);
    // The highest visible level is the filled dot, the connector's start, and the table row, even when a lower one scores better.
    return { family, rows: levels, endpoint: levels.at(-1)! };
  });
  const labels = series.map(({ endpoint }) => endpoint).sort((a, b) => b.score - a.score);
  const rowHeight = Math.max(34, Math.min(44, Math.floor((bottom - scoreHeaderHeight) / labels.length)));
  return {
    left, right, top, bottom, x, y, width, height, stacked, series, labels, rowHeight, frontier,
    frontierIds: new Set(frontier.map((row) => row.id)),
    // In drawing order, so the last of several overlapping points is the one on top.
    points: series.flatMap((line) => line.rows).map((row): ScatterPoint => ({ row, x: x(row.value), y: y(row.score) })),
    // A table with too many rows scrolls, where a fixed connector would point at the wrong one.
    connectors: !stacked && scoreHeaderHeight + labels.length * rowHeight <= bottom,
    // Five ticks keep the narrow phone axis calm.
    xTicks: axisTicks(x, metric, narrow ? 5 : 12, (ticks) => spacedLabels(ticks, x, metric)),
    yTicks: roundTicks(y.domain, 6),
    path: (line: readonly ScatterRow[]) => line.map((row, index) => `${index ? 'L' : 'M'}${x(row.value)},${y(row.score)}`).join(''),
  };
}
export type ScatterGeometry = ReturnType<typeof scatterGeometry>;

/**
 * Where a floating card goes: the corner covering the fewest points, never the active one.
 * If every corner would cover the active point, the card sits beside it. The first corner wins ties.
 */
export function cardPosition({ points, width, height, right }: ScatterGeometry, activeId: string | undefined, card: { width: number; height: number }) {
  const [near, far] = [64, right - card.width];
  const [high, low] = [34, Math.max(8, height - 74 - card.height)];
  const corners = [{ left: far, top: low }, { left: near, top: high }, { left: far, top: high }, { left: near, top: low }].map((corner) => {
    const covered = points.filter(({ row, x, y }) => {
      const margin = row.id === activeId ? 12 : 6;
      return x >= corner.left - margin && x <= corner.left + card.width + margin && y >= corner.top - margin && y <= corner.top + card.height + margin;
    });
    return { corner, covered: covered.length, hidesActive: covered.some(({ row }) => row.id === activeId) };
  });
  const [best] = corners.filter(({ hidesActive }) => !hidesActive).sort((a, b) => a.covered - b.covered);
  const active = points.find(({ row }) => row.id === activeId);
  if (best || !active) return (best ?? corners[0]!).corner;
  return {
    left: active.x > width / 2 ? Math.max(0, active.x - 16 - card.width) : Math.min(width - card.width - 8, active.x + 16),
    top: Math.max(8, Math.min(height - card.height - 8, active.y - card.height / 2)),
  };
}
