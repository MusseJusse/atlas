import type { BbcArm, BbwArm, Tier } from './data/bob-bench';
import { linearScale } from './scales';

export type Focus = 'all' | '24gb' | '16gb';

// Cloud arms have no VRAM, so they ride along with the 24 GB tier they compete with.
export const focusTiers = {
  all: ['24gb', '16gb', 'cloud'],
  '24gb': ['24gb', 'cloud'],
  '16gb': ['16gb'],
} as const satisfies Record<Focus, readonly Tier[]>;
type Plot = { left: number; right: number; top: number; bottom: number };
type Box = { x0: number; y0: number; x1: number; y1: number };

/** Each tier's Pareto frontier, fastest first: no arm in the same tier is both faster and better. */
export function tierFrontiers(arms: BbwArm[]) {
  const frontiers = new Map<Tier, BbwArm[]>();
  for (const arm of arms.toSorted((a, b) => a.hours - b.hours || b.score - a.score)) {
    const list = frontiers.get(arm.tier) ?? [];
    if (!list.length || arm.score > list.at(-1)!.score) list.push(arm);
    frontiers.set(arm.tier, list);
  }
  return frontiers;
}

// 12px UI text averages under 6.5px a character, so labels never claim less room than they take.
const textWidth = (text: string) => text.length * 6.5;
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const inside = (a: Box, plot: Plot) => a.x0 >= plot.left && a.x1 <= plot.right && a.y0 >= plot.top - 6 && a.y1 <= plot.bottom;

// Right, left, then the four diagonals: [dx, baseline dy, anchor].
const spots = [
  [9, 4, 'start'], [-9, 4, 'end'], [6, -9, 'start'], [6, 17, 'start'], [-6, -9, 'end'], [-6, 17, 'end'],
] as const;

export type PlacedLabel = { x: number; y: number; anchor: 'start' | 'end' };

/**
 * Places each label at the first spot that stays in the plot and clears every dot and earlier
 * label. Points come in priority order; a label with no free spot is left out.
 */
export function placeLabels(points: { x: number; y: number; text: string; labelled: boolean }[], plot: Plot) {
  const taken: Box[] = points.map(({ x, y }) => ({ x0: x - 6, y0: y - 6, x1: x + 6, y1: y + 6 }));
  return points.map(({ x, y, text, labelled }): PlacedLabel | null => {
    if (!labelled) return null;
    const width = textWidth(text);
    for (const [dx, dy, anchor] of spots) {
      const lx = x + dx;
      const ly = y + dy;
      const box = anchor === 'start'
        ? { x0: lx, y0: ly - 10, x1: lx + width, y1: ly + 3 }
        : { x0: lx - width, y0: ly - 10, x1: lx, y1: ly + 3 };
      if (!inside(box, plot) || taken.some((other) => overlaps(box, other))) continue;
      taken.push(box);
      return { x: lx, y: ly, anchor };
    }
    return null;
  });
}

const padded = (low: number, high: number, minSpan: number): [number, number] => {
  const span = Math.max(high - low, minSpan);
  const middle = (low + high) / 2;
  return [middle - span * 0.6, middle + span * 0.6];
};

/**
 * Score against wall-clock hours. Focusing a tier zooms both axes to its arms; arms from other
 * tiers that still fall inside the view stay as unlabelled grey dots.
 */
export function bbwGeometry(arms: BbwArm[], focus: Focus, width: number, height: number) {
  const phone = width < 520;
  const plot = { left: phone ? 40 : 52, right: width - (phone ? 8 : 16), top: 14, bottom: height - 40 };
  const tiers: readonly Tier[] = focusTiers[focus];
  const isActive = (arm: BbwArm) => tiers.includes(arm.tier);
  const focused = arms.filter(isActive);
  const hours = focused.map((arm) => arm.hours);
  const scores = focused.map((arm) => arm.score);
  const tickCount = phone ? 4 : 8;
  const x = linearScale(padded(Math.min(...hours), Math.max(...hours), 0.6), [plot.left, plot.right], { nice: tickCount });
  const y = linearScale(padded(Math.min(...scores), Math.max(...scores), 0.012), [plot.bottom, plot.top], { nice: phone ? 5 : 6 });
  const xTicks = x.ticks(tickCount);
  const yTicks = y.ticks(phone ? 5 : 6);
  const [xMin, xMax] = [xTicks[0]!, xTicks.at(-1)!];
  const [yMin, yMax] = [yTicks[0]!, yTicks.at(-1)!];
  const visible = (arm: BbwArm) => arm.hours >= xMin && arm.hours <= xMax && arm.score >= yMin && arm.score <= yMax;
  const frontiers = tierFrontiers(arms);
  const frontierIds = new Set([...frontiers.values()].flat().map((arm) => arm.id));
  // Best scores claim label space first.
  const shown = arms.filter(visible).toSorted((a, b) => Number(isActive(b)) - Number(isActive(a)) || b.score - a.score);
  const points = shown.map((arm) => ({
    arm,
    x: x(arm.hours),
    y: y(arm.score),
    active: isActive(arm),
    frontier: frontierIds.has(arm.id),
  }));
  const labels = placeLabels(
    points.map((point) => ({ x: point.x, y: point.y, text: `${point.arm.model} ${point.arm.setting}`, labelled: point.active })),
    plot,
  );
  const lines = [...frontiers]
    .map(([tier, list]) => ({ tier, active: tiers.includes(tier), points: list.filter(visible) }))
    .filter((line) => line.points.length > 1)
    .map(({ tier, active, points }) => ({
      tier,
      active,
      d: points.map((arm, index) => `${index ? 'L' : 'M'}${x(arm.hours)},${y(arm.score)}`).join(''),
    }));
  const step = yTicks.length > 1 ? yTicks[1]! - yTicks[0]! : 0.01;
  const decimals = Math.max(2, -Math.floor(Math.log10(step) + 1e-9));
  return {
    plot,
    points: points.map((point, index) => ({ ...point, label: labels[index] ?? null })),
    lines,
    xTicks: xTicks.map((value) => ({ value, x: x(value), label: `${+value.toFixed(2)}h` })),
    yTicks: yTicks.map((value) => ({ value, y: y(value), label: value.toFixed(decimals) })),
  };
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Spreads right-edge labels at least `gap` apart, staying between `top` and `bottom`. */
export function spreadLabels(ys: number[], gap: number, top: number, bottom: number) {
  const order = ys.map((y, index) => ({ y, index })).sort((a, b) => a.y - b.y);
  for (let i = 0; i < order.length; i++) {
    order[i]!.y = Math.max(order[i]!.y, i ? order[i - 1]!.y + gap : top);
  }
  for (let i = order.length - 1; i >= 0; i--) {
    order[i]!.y = Math.min(order[i]!.y, i < order.length - 1 ? order[i + 1]!.y - gap : bottom);
  }
  const out = Array<number>(ys.length);
  for (const { y, index } of order) out[index] = y;
  return out;
}

/**
 * BBC: tasks solved against minutes into the run budget. Each run is a dot where its agent
 * stopped; each arm's mean carries a dotted line to the end of the budget it left unused.
 */
export function bbcGeometry(arms: BbcArm[], tasks: number, budget: number, width: number, height: number) {
  const endLabels = width >= 560;
  const plot = { left: 40, right: width - (endLabels ? 196 : 10), top: 12, bottom: height - 40 };
  const x = linearScale([0, budget], [plot.left, plot.right]);
  const y = linearScale([0, tasks], [plot.bottom, plot.top]);
  const stepMinutes = plot.right - plot.left < 420 ? 30 : 15;
  const xTicks = Array.from({ length: Math.floor(budget / stepMinutes) + 1 }, (_, index) => index * stepMinutes);
  const yStep = plot.bottom - plot.top < 260 ? 20 : 10;
  const yTicks = [...Array.from({ length: Math.floor(tasks / yStep) + 1 }, (_, index) => index * yStep), tasks]
    .filter((value, index, all) => all.indexOf(value) === index && (value === tasks || tasks - value >= yStep / 2));
  const summaries = arms.map((arm) => {
    const solved = mean(arm.runs.map((run) => run.solved));
    const stoppedAt = mean(arm.runs.map((run) => run.stoppedAt));
    return {
      arm,
      solved,
      stoppedAt,
      x: x(stoppedAt),
      y: y(solved),
      runs: arm.runs.map((run) => ({ x: x(run.stoppedAt), y: y(run.solved) })),
    };
  });
  const labelYs = spreadLabels(summaries.map((summary) => summary.y), 17, plot.top + 4, plot.bottom);
  return {
    plot,
    endLabels,
    arms: summaries.map((summary, index) => ({ ...summary, labelY: labelYs[index]! })),
    xTicks: xTicks.map((value) => ({ value, x: x(value), label: `${value}m` })),
    yTicks: yTicks.map((value) => ({ value, y: y(value), label: String(value) })),
  };
}
