import { linearScale, logScale } from '../scales';
import { scatterDomain, scatterRows } from '../scatter-data';
import { paretoFrontier } from '../catalog-store';
import type { Model } from '../data/schema';
import { formatTick } from '../formatModel';
import { durationTicks } from '../scales';
import type { Metric, ScoreMetric } from '../chart-definitions';

export type MeasuredRow = Model & { value: number };
export type ScatterRow = MeasuredRow & { score: number };

/** Keep null measurements absent and give geometry an explicit numeric value. */
export function measureRows(rows: Model[], metric: Metric): MeasuredRow[] {
  return rows.flatMap((row) => {
    const value = row[metric];
    return value == null ? [] : [{ ...row, value }];
  });
}

export function measureScatterRows(rows: Model[], metric: Metric, linear: boolean, score: ScoreMetric = 'intelligence'): ScatterRow[] {
  // scatterRows guarantees both measurements before this single projection.
  return scatterRows(rows, metric, linear, score).map((row) => ({ ...row, value: row[metric]!, score: row[score]! }));
}

// Leave room for the elbows between the plot and the score columns.
export const scoreTableWidth = 284;
export const scoreHeaderHeight = 38;

export function scatterLabelGutter(width: number, labels: boolean) {
  return labels && width >= 812 ? scoreTableWidth + 76 : 0;
}

/** Geometry depends only on measured rows, dimensions and the visible axis choices. */
export function scatterGeometry(
  rows: ScatterRow[],
  metric: Metric,
  width: number,
  height: number,
  labelsEnabled: boolean,
  linear: boolean,
  frontierEnabled = true,
) {
  const mobile = width < 600;
  const left = mobile ? 46 : 64;
  const gutter = scatterLabelGutter(width, labelsEnabled);
  const right = width - (gutter || 24);
  const top = 30;
  const bottom = Math.max(130, height - 60);
  const domain = scatterDomain(rows, metric, linear);
  const x = linear
    ? linearScale(domain, [left, right], { nice: true })
    : logScale(domain, [left, right]);
  let minScore = 30;
  let maxScore = 50;
  for (let i = 0; i < rows.length; i++) {
    const s = rows[i]!.score;
    if (s < minScore) minScore = s;
    if (s > maxScore) maxScore = s;
  }
  const scoreMin = Math.max(0, Math.floor((minScore - 4) / 10) * 10);
  const scoreMax = Math.ceil((maxScore + 2) / 5) * 5;
  const y = linearScale([scoreMin, scoreMax], [bottom, top]);
  const frontier = frontierEnabled ? paretoFrontier(rows, metric, (row) => row.score) : [];
  const frontierIds = frontierEnabled ? new Set(frontier.map((row) => row.id)) : new Set<string>();
  const frontierFamilies = frontierEnabled ? new Set(frontier.map((row) => row.family)) : new Set<string>();
  const grouped = new Map<string, ScatterRow[]>();
  for (const row of rows) {
    const id = row.codingAgent ? row.id : row.family;
    let list = grouped.get(id);
    if (!list) {
      list = [];
      grouped.set(id, list);
    }
    list.push(row);
  }
  const series = [...grouped].map(([id, list]) => ({
    id,
    family: list[0]!.family,
    rows: list.length > 1 ? list.toSorted((a, b) => a.effortOrder - b.effortOrder) : list,
  }));
  const points = rows.map((row) => ({ row, x: x(row.value), y: y(row.score) }));
  // The last visible reasoning level can score below an earlier one. Use the same
  // endpoint for the filled dot, connector and selectable row at every width.
  const labels = series.map(({ rows }) => rows.at(-1)!).sort((a, b) => b.score - a.score);
  const rowHeight = Math.max(34, Math.min(44, Math.floor((bottom - scoreHeaderHeight) / labels.length)));
  // Dense selections scroll independently. A fixed connector would point at the wrong row.
  const connectors = gutter > 0 && scoreHeaderHeight + labels.length * rowHeight <= bottom;
  const tickSteps = (targets: number[]) => x.ticks(mobile ? 4 : 10).filter((value) => {
    if (linear) return true;
    const significant = value / 10 ** Math.floor(Math.log10(value));
    return targets.some((target) => Math.abs(significant - target) < 0.001);
  });
  // Use the densest tick set whose labels all fit, so wide cost ranges never run labels together.
  // Phones also stop at five 1-3 ticks, which keeps the narrow axis calm.
  // Time ticks land on whole durations (1m, 5m, 30m), never at "8.3m", densest set first.
  const [low, high] = domain;
  const durations = [
    [10, 20, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200, 14400],
    [10, 30, 60, 300, 600, 1200, 3600, 14400],
    [10, 60, 600, 3600],
  ];
  const tickSets = metric !== 'time'
    ? (mobile ? [[1, 3], [1]] : [[1, 2, 5], [1, 3], [1]]).map(tickSteps)
    : linear
      ? [durationTicks(high).filter((value) => value >= low)]
      : durations.map((set) => set.filter((value) => value >= low && value <= high));
  const roundTicks = tickSets.find((ticks) =>
    ticks.length > 0 && (!mobile || ticks.length <= 5) && spacedAxisTicks(ticks, x, metric).length === ticks.length,
  ) ?? tickSets.at(-1)!;
  // A narrow range can fall between every round value, so label whatever evenly spaced ticks fit.
  const logTicks = roundTicks.length ? roundTicks : spacedAxisTicks(x.ticks(5), x, metric).map((tick) => tick.value);
  const path = (data: ScatterRow[]) =>
    data
      .map((model, index) => `${index ? 'L' : 'M'}${x(model.value)},${y(model.score)}`)
      .join('');
  return {
    left,
    right,
    top,
    bottom,
    x,
    y,
    frontier,
    frontierIds,
    frontierFamilies,
    series,
    points,
    labels,
    rowHeight,
    connectors,
    stacked: !gutter,
    logTicks,
    path,
  };
}

export type ScatterGeometry = ReturnType<typeof scatterGeometry>;

/** Keep tick labels readable when precise low prices need more characters. */
export function spacedAxisTicks(values: number[], position: (value: number) => number, metric: Metric) {
  let edge = -Infinity;
  const used = new Set<string>();
  return values.flatMap((value) => {
    const label = formatTick(value, metric);
    const x = position(value);
    const halfWidth = label.length * 3.5;
    if (used.has(label) || x - halfWidth < edge + 10) return [];
    edge = x + halfWidth;
    used.add(label);
    return [{ value, label, x }];
  });
}
