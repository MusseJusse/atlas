import type { ScatterRow } from './scatter-geometry';

export type ScatterPoint = { row: ScatterRow; x: number; y: number };

/** Movement slop before classifying a touch as vertical scroll vs chart scrub. */
export const TOUCH_MOVE_SLOP = 8;
/** Press-and-hold duration before engaging 2D scrub in any direction. */
export const TOUCH_HOLD_MS = 180;
/** Generous SVG-unit snap radius for quick taps on touch screens. */
export const TOUCH_TAP_RADIUS = 38;
/** SVG-unit radius within which neighboring models are treated as an overlapping cluster. */
export const TOUCH_CLUSTER_RADIUS = 14;
/** Suppression window for synthetic mouse/click events fired after touchend. */
export const TOUCH_GHOST_MS = 450;

export type TouchDirection = 'pending' | 'scrolling' | 'scrubbing';

/**
 * Classify an initial touch displacement as vertical page scroll or chart scrub.
 * Vertical dominance hands control to native scrolling; horizontal/diagonal drags engage scrubbing.
 */
export function classifyTouchMove(dx: number, dy: number, slop = TOUCH_MOVE_SLOP): TouchDirection {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (Math.hypot(absX, absY) < slop) return 'pending';
  return absY > absX * 1.15 ? 'scrolling' : 'scrubbing';
}

function comparePoints(a: ScatterPoint, b: ScatterPoint) {
  if (a.row.score !== b.row.score) return b.row.score - a.row.score;
  if (a.row.effortOrder !== b.row.effortOrder) return b.row.effortOrder - a.row.effortOrder;
  return a.row.id.localeCompare(b.row.id);
}

/**
 * Snap a touch coordinate to the nearest visible scatter point with proportional hysteresis.
 * Hysteresis eliminates midpoint jitter while still stepping smoothly across tight clusters.
 */
export function snapTouchPoint(
  points: readonly ScatterPoint[],
  x: number,
  y: number,
  currentId: string | null,
  maxRadius: number,
): ScatterPoint | null {
  const maxD2 = maxRadius === Infinity ? Infinity : maxRadius * maxRadius;
  let best: ScatterPoint | null = null;
  let bestD2 = maxD2;
  let current: ScatterPoint | null = null;
  let currentD2 = Infinity;

  for (const point of points) {
    const d2 = (point.x - x) ** 2 + (point.y - y) ** 2;
    if (point.row.id === currentId) {
      current = point;
      currentD2 = d2;
    }
    if (d2 > maxD2) continue;
    if (
      best === null
      || d2 < bestD2 - 1e-6
      || (Math.abs(d2 - bestD2) <= 1e-6 && (
        point.row.id === currentId
        || (best.row.id !== currentId && comparePoints(point, best) < 0)
      ))
    ) {
      best = point;
      bestD2 = d2;
    }
  }

  if (!best) return null;
  if (current && best.row.id !== current.row.id && currentD2 <= maxD2) {
    const distCurrent = Math.sqrt(currentD2);
    const distBest = Math.sqrt(bestD2);
    const gap = Math.hypot(current.x - best.x, current.y - best.y);
    const hysteresis = Math.min(3.5, gap * 0.25);
    if (distCurrent <= distBest + hysteresis) return current;
  }

  return best;
}

/**
 * Find overlapping or closely clustered models near an anchor point.
 * Returns at most one point per model family (keeping the anchor for its own family and
 * picking the nearest dot for each neighboring family), sorted deterministically by score.
 */
export function nearbyCluster(
  points: readonly ScatterPoint[],
  anchor: ScatterPoint,
  radius = TOUCH_CLUSTER_RADIUS,
): ScatterPoint[] {
  const r2 = radius * radius;
  const byFamily = new Map<string, { point: ScatterPoint; d2: number }>();
  byFamily.set(anchor.row.family, { point: anchor, d2: 0 });

  for (const point of points) {
    if (point.row.family === anchor.row.family) continue;
    const d2 = (point.x - anchor.x) ** 2 + (point.y - anchor.y) ** 2;
    if (d2 > r2) continue;
    const existing = byFamily.get(point.row.family);
    if (!existing || d2 < existing.d2 - 1e-6 || (Math.abs(d2 - existing.d2) <= 1e-6 && comparePoints(point, existing.point) < 0)) {
      byFamily.set(point.row.family, { point, d2 });
    }
  }

  return [...byFamily.values()]
    .map((entry) => entry.point)
    .sort(comparePoints);
}

/** Short label for the mobile reasoning level stepper so up to 6 levels fit on one line at 360px. */
export function shortEffortLabel(effort: string, effortLabel: string): string {
  switch (effort) {
    case 'none':
      return 'None';
    case 'minimal':
      return 'Min';
    case 'low':
      return 'Low';
    case 'medium':
      return 'Med';
    case 'default':
      return 'Default';
    case 'high':
      return 'High';
    case 'xhigh':
      return 'xHigh';
    case 'max':
      return 'Max';
    case 'persistent':
      return 'Max+';
    default:
      return effortLabel.charAt(0).toUpperCase() + effortLabel.slice(1);
  }
}

/** Step cleanly to an adjacent reasoning configuration of the selected model. */
export function stepEffort<Row extends { id: string }>(
  familyRows: readonly Row[],
  currentId: string,
  delta: -1 | 1,
): Row | null {
  const index = familyRows.findIndex((row) => row.id === currentId);
  if (index === -1) return null;
  const next = familyRows[index + delta];
  return next ?? null;
}
