import { placeScatterLabels } from './scatter-labels';
import { linearScale, logScale } from '../scales';
import { scatterDomain, scatterRows } from '../scatter-data';
import { paretoFrontier } from '../catalog-store';
import type { Model } from '../data/schema';
import { format } from '../formatModel';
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

/**
 * Reserve space on the right when names cannot fit beside the data. Plots narrower than 480px
 * use the legend below instead; plots under 760px get a slimmer gutter that still fits short names.
 */
export function scatterLabelGutter(width: number, labels: boolean) {
  return !labels || width < 480 ? 0 : width < 760 ? 165 : 235;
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

  const top = 30;
  const bottom = Math.max(130, height - 60);
  const domain = scatterDomain(rows, metric, linear);
  const scale = (right: number) => linear
    ? linearScale(domain, [left, right], { nice: true })
    : logScale(domain, [left, right]);
  let minScore = 30;
  let maxScore = 50;
  for (let i = 0; i < rows.length; i++) {
    const s = rows[i]!.score;
    if (s < minScore) minScore = s;
    if (s > maxScore) maxScore = s;
  }
  const scoreMin = Math.max(0, Math.floor((minScore - 4) / 5) * 5);
  const scoreMax = Math.ceil((maxScore + 2) / 10) * 10;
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
  const fullWidth = width - 24;
  const direct = labelsEnabled && !rows.some((row) => metric === 'cost' && row.taskPricing?.basis === 'api-fallback')
    ? placeScatterLabels(series, scale(fullWidth), y, left, fullWidth, bottom)
    : null;
  const right = direct ? fullWidth : width - (scatterLabelGutter(width, labelsEnabled) || 24);
  const x = scale(right);
  const points = rows.map((row) => ({ row, x: x(row.value), y: y(row.score) }));
  const labelPositions = series
    .map((entry) => ({ ...entry, end: direct?.get(entry.id)?.anchor.row ?? entry.rows.at(-1)! }))
    .sort((a, b) => y(a.end.score) - y(b.end.score));
  const agentLabels = rows.some((row) => row.codingAgent);
  // Labels never pack tighter than a readable row: 40px for two-line agent labels, 14px for model labels,
  // which drop to 12px below 18px rows. Denser selections label every nth series; every point stays interactive.
  const labelCapacity = Math.max(1, Math.floor((bottom - top) / (agentLabels ? 40 : 14)) + 1);
  const labelStep = direct ? 1 : Math.ceil(labelPositions.length / labelCapacity);
  const visibleLabels = labelPositions.filter((_, index) => index % Math.max(1, labelStep) === 0);
  const labelSpacing = Math.min(agentLabels ? 40 : 24, (bottom - top) / Math.max(1, visibleLabels.length - 1));
  let lastY = top - labelSpacing;
  const labels = visibleLabels.map((entry) => {
    lastY = Math.max(y(entry.end.score), lastY + labelSpacing);
    return { ...entry, y: lastY };
  });
  let nextY = bottom + labelSpacing;
  for (let i = labels.length - 1; i >= 0; i--) {
    const label = labels[i]!;
    label.y = Math.min(label.y, nextY - labelSpacing);
    nextY = label.y;
  }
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
  const logTicks = tickSets.find((ticks) =>
    (!mobile || ticks.length <= 5) && spacedAxisTicks(ticks, x, metric).length === ticks.length,
  ) ?? tickSets.at(-1)!;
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
    direct,
    labelSpacing,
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
    const label = format(value, metric, true);
    const x = position(value);
    const halfWidth = label.length * 3.5;
    if (used.has(label) || x - halfWidth < edge + 10) return [];
    edge = x + halfWidth;
    used.add(label);
    return [{ value, label, x }];
  });
}
