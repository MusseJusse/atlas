import { durationTicks, linearScale, logScale } from '../scales';
import { scatterDomain, scatterRows } from '../scatter-data';
import { paretoFrontier } from '../catalog-store';
import type { Model } from '../data/schema';
import { formatTick, shortName } from '../formatModel';
import { frontierFamilies as defaultFrontierFamilies } from '../model-presentation';
import type { Metric } from '../chart-definitions';

export type MeasuredRow = Model & { value: number };
export type ScatterRow = MeasuredRow & { score: number };
export type LabelBox = { left: number; right: number; top: number; bottom: number };
export type PlotLabel = {
  row: ScatterRow;
  text: string;
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  box: LabelBox;
};

const defaultFrontierSet = new Set<string>(defaultFrontierFamilies);

/** Conservative pixel width estimate for 11px IBM Plex Sans direct plot labels. */
export function estimatePlotLabelWidth(text: string): number {
  let width = 4;
  for (const ch of text) {
    if (/[ilI1.,'|\s-]/.test(ch)) width += 3.8;
    else if (/[MWmw@%]/.test(ch)) width += 8.2;
    else if (/[A-Z]/.test(ch)) width += 7.0;
    else width += 6.1;
  }
  return width;
}

const plotLabelHeight = 14;
const plotLabelAscent = 10;
const plotLabelDescent = 4;

type CandidateOffset = readonly [dx: number, dy: number, anchor: 'start' | 'middle' | 'end', penalty: number];
const labelCandidates: readonly CandidateOffset[] = [
  [-11, 3.5, 'end', 0],
  [11, 3.5, 'start', 0.4],
  [0, -12, 'middle', 0.8],
  [-6, -12, 'end', 1.1],
  [6, -12, 'start', 1.1],
  [0, 17, 'middle', 1.4],
  [6, 17, 'start', 1.6],
  [-6, 17, 'end', 1.6],
  [-12, -9, 'end', 2.4],
  [12, -9, 'start', 2.4],
  [12, 15, 'start', 2.8],
  [-12, 15, 'end', 2.8],
  [-16, -2, 'end', 4.5],
  [16, -2, 'start', 4.5],
  [-16, 10, 'end', 4.8],
  [16, 10, 'start', 4.8],
  [0, -19, 'middle', 5.2],
  [0, 23, 'middle', 5.5],
];

function labelBoxAt(x: number, y: number, width: number, anchor: 'start' | 'middle' | 'end'): LabelBox {
  const left = anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2;
  return {
    left,
    right: left + width,
    top: y - plotLabelAscent,
    bottom: y + plotLabelDescent,
  };
}

function boxesOverlap(a: LabelBox, b: LabelBox, hPad: number, vPad: number): boolean {
  return a.left - hPad < b.right && a.right + hPad > b.left && a.top - vPad < b.bottom && a.bottom + vPad > b.top;
}

function circleIntersectsBox(cx: number, cy: number, radius: number, box: LabelBox): boolean {
  const nearestX = Math.max(box.left, Math.min(cx, box.right));
  const nearestY = Math.max(box.top, Math.min(cy, box.bottom));
  const dx = cx - nearestX;
  const dy = cy - nearestY;
  return dx * dx + dy * dy < radius * radius;
}

function segmentIntersectsBox(x1: number, y1: number, x2: number, y2: number, box: LabelBox): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const checks: readonly [number, number][] = [
    [-dx, x1 - box.left],
    [dx, box.right - x1],
    [-dy, y1 - box.top],
    [dy, box.bottom - y1],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 <= t1;
}

function placePlotLabels({
  labels,
  points,
  series,
  x,
  y,
  paretoFamilies,
  frontierIds,
  frontierEnabled,
  left,
  bottom,
  width,
}: {
  labels: ScatterRow[];
  points: { row: ScatterRow; x: number; y: number }[];
  series: { family: string; rows: ScatterRow[] }[];
  x: (value: number) => number;
  y: (value: number) => number;
  paretoFamilies: Set<string>;
  frontierIds: Set<string>;
  frontierEnabled: boolean;
  left: number;
  bottom: number;
  width: number;
}): PlotLabel[] {
  if (width < 200 || bottom < 130 || labels.length === 0) return [];
  const mobile = width < 600;
  const maxLabels = mobile ? 6 : 8;
  const bounds: LabelBox = {
    left: left + 4,
    right: width - 8,
    top: 6,
    bottom: bottom - 6,
  };
  if (bounds.right - bounds.left < 60 || bounds.bottom - bounds.top < plotLabelHeight) return [];

  const endpointIds = new Set(labels.map((row) => row.id));
  const topScoreFamilies = new Set(labels.slice(0, 3).map((row) => row.family));
  const eligible = frontierEnabled
    ? labels.filter((row) => frontierIds.has(row.id))
    : labels;

  // Prioritize Pareto-optimal and top-scoring flagship models so the most important dots get first pick of open space.
  const priority = (row: ScatterRow) => {
    const onPareto = paretoFamilies.has(row.family);
    const isTop = topScoreFamilies.has(row.family);
    const isFrontier = defaultFrontierSet.has(row.family);
    if (onPareto || isTop) return isFrontier ? 0 : 1;
    return isFrontier ? 2 : 3;
  };
  const candidates = eligible.toSorted((a, b) => priority(a) - priority(b) || b.score - a.score);

  const segments: [number, number, number, number][] = [];
  for (const entry of series) {
    for (let i = 1; i < entry.rows.length; i++) {
      const prev = entry.rows[i - 1]!;
      const curr = entry.rows[i]!;
      segments.push([x(prev.value), y(prev.score), x(curr.value), y(curr.score)]);
    }
  }

  const placed: PlotLabel[] = [];
  for (const row of candidates) {
    if (placed.length >= maxLabels) break;
    const text = shortName(row);
    const labelWidth = estimatePlotLabelWidth(text);
    const px = x(row.value);
    const py = y(row.score);

    const candidatesForPoint: CandidateOffset[] = [...labelCandidates];
    // Near the right edge, allow above/below labels right-aligned to the plot edge as long as they stay anchored over the dot.
    const edgeDx = bounds.right - px;
    if (edgeDx >= -6 && edgeDx < labelWidth / 2) {
      candidatesForPoint.push(
        [edgeDx, -12, 'end', 1.3],
        [edgeDx, 18, 'end', 1.8],
        [edgeDx, -18, 'end', 3.6],
        [edgeDx, 23, 'end', 3.8],
      );
    }

    let best: { label: PlotLabel; cost: number } | null = null;
    for (const [dx, dy, anchor, basePenalty] of candidatesForPoint) {
      const lx = px + dx;
      const ly = py + dy;
      const box = labelBoxAt(lx, ly, labelWidth, anchor);
      if (box.left < bounds.left || box.right > bounds.right || box.top < bounds.top || box.bottom > bounds.bottom) {
        continue;
      }
      if (placed.some((existing) => boxesOverlap(box, existing.box, 6, 4))) continue;
      if (points.some((pt) => circleIntersectsBox(pt.x, pt.y, endpointIds.has(pt.row.id) ? 9 : 6.5, box))) {
        continue;
      }
      let crossings = 0;
      for (const [x1, y1, x2, y2] of segments) {
        if (segmentIntersectsBox(x1, y1, x2, y2, box)) crossings++;
      }
      const cost = basePenalty + crossings * 3.5;
      if (!best || cost < best.cost) {
        best = { label: { row, text, x: lx, y: ly, anchor, box }, cost };
      }
    }
    if (best) placed.push(best.label);
  }
  return placed;
}

/** Keep null measurements absent and give geometry an explicit numeric value. */
export function measureRows(rows: Model[], metric: Metric): MeasuredRow[] {
  return rows.flatMap((row) => {
    const value = row[metric];
    return value == null ? [] : [{ ...row, value }];
  });
}

export function measureScatterRows(rows: Model[], metric: Metric, linear: boolean): ScatterRow[] {
  // scatterRows guarantees both measurements before this single projection.
  return scatterRows(rows, metric, linear).map((row) => ({ ...row, value: row[metric]!, score: row.intelligence! }));
}

// Leave room for the elbows between the plot and the score columns.
export const scoreTableWidth = 284;
export const scoreHeaderHeight = 38;

function scatterLabelGutter(width: number, labels: boolean) {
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
  const top = mobile ? 18 : 30;
  const bottom = Math.max(130, height - 60);
  const domain = scatterDomain(rows, metric, linear);
  const x = linear
    ? linearScale(domain, [left, right], { nice: true })
    : logScale(domain, [left, right]);
  const scores = rows.map((row) => row.score);
  const scoreMin = Math.max(0, Math.floor((Math.min(30, ...scores) - 4) / 10) * 10);
  const scoreMax = Math.ceil((Math.max(50, ...scores) + 2) / 5) * 5;
  const y = linearScale([scoreMin, scoreMax], [bottom, top]);
  const pareto = paretoFrontier(rows, metric);
  const paretoFamilies = new Set(pareto.map((row) => row.family));
  const frontier = frontierEnabled ? pareto : [];
  const frontierIds = new Set(frontier.map((row) => row.id));
  const frontierFamilies = new Set(frontier.map((row) => row.family));
  const grouped = Map.groupBy(rows, (row) => row.family);
  const series = [...grouped].map(([family, list]) => ({
    family,
    rows: list.length > 1 ? list.toSorted((a, b) => a.effortOrder - b.effortOrder) : list,
  }));
  const points = rows.map((row) => ({ row, x: x(row.value), y: y(row.score) }));
  // The last visible reasoning level can score below an earlier one. Use the same
  // endpoint for the filled dot, connector and selectable row at every width.
  const labels = series.map(({ rows }) => rows.at(-1)!).sort((a, b) => b.score - a.score);
  const rowHeight = Math.max(34, Math.min(44, Math.floor((bottom - scoreHeaderHeight) / labels.length)));
  // Dense selections scroll independently. A fixed connector would point at the wrong row.
  const connectors = gutter > 0 && scoreHeaderHeight + labels.length * rowHeight <= bottom;
  // When no right-side leader lines connect dots to the score table, label top/frontier models directly on the plot.
  const plotLabels = connectors
    ? []
    : placePlotLabels({
        labels,
        points,
        series,
        x,
        y,
        paretoFamilies,
        frontierIds,
        frontierEnabled,
        left,
        bottom,
        width,
      });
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
  const logTicks = roundTicks.length ? roundTicks : spacedAxisTicks(x.ticks(5), x, metric);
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
    plotLabels,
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
  return values.filter((value) => {
    const label = formatTick(value, metric);
    const x = position(value);
    const halfWidth = label.length * 3.5;
    if (used.has(label) || x - halfWidth < edge + 10) return false;
    edge = x + halfWidth;
    used.add(label);
    return true;
  });
}
