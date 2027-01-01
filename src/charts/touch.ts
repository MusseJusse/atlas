import { useRef } from 'preact/hooks';
import type { TouchEvent } from 'react';
import type { ScatterPoint } from './scatter-geometry';
import type { ChartSelection } from './selection';

/** Movement before a touch counts as a scroll or a scrub. */
const slop = 8;
/** Pressing this long starts a scrub in any direction, including vertical. */
const holdMs = 180;
const tapRadius = 38;
const clusterRadius = 14;

type Position = { x: number; y: number };
type Gesture =
  | { kind: 'idle' }
  | Position & { kind: 'pending'; timer: ReturnType<typeof setTimeout> }
  | { kind: 'scrolling' }
  | { kind: 'scrubbing'; id: string };

/** The topmost point wins an exact overlap. A sticky point wins until another is clearly nearer, so a finger between two points doesn't flicker. */
export function nearestPoint(points: readonly ScatterPoint[], { x, y }: Position, radius: number, stickyId?: string) {
  const distance = (point: ScatterPoint) => Math.hypot(point.x - x, point.y - y) - (point.row.id === stickyId ? 3 : 0);
  return points.filter((point) => distance(point) <= radius).reverse().sort((a, b) => distance(a) - distance(b))[0];
}

/** The nearest configuration of each model that overlaps `anchor`, best score first. */
function overlappingModels(points: readonly ScatterPoint[], anchor: ScatterPoint) {
  const near = points.filter((point) => Math.hypot(point.x - anchor.x, point.y - anchor.y) <= clusterRadius);
  return [...Map.groupBy(near, (point) => point.row.family).values()]
    .map((family) => nearestPoint(family, anchor, clusterRadius)!)
    .sort((a, b) => b.row.score - a.row.score || a.row.id.localeCompare(b.row.id));
}

/** The overlapping models around the active point. Stepping through them keeps the cluster it started with. */
export function currentCluster(points: readonly ScatterPoint[], { active, current }: ChartSelection) {
  if (current.kind === 'pin' && current.cluster) return current.cluster.flatMap((id) => points.filter((point) => point.row.id === id));
  const anchor = points.find((point) => point.row.id === active?.id);
  return anchor ? overlappingModels(points, anchor) : [];
}

/** Pin the next overlapping model, keeping the same order all the way around. */
export function cycleCluster(cluster: readonly ScatterPoint[], { active, select }: ChartSelection) {
  const index = cluster.findIndex((point) => point.row.family === active?.family);
  const next = cluster[(index + 1) % cluster.length];
  if (!next) return;
  select({ kind: 'pin', id: next.row.id, cluster: cluster.map((point) => point.row.id) });
  tick();
}

/** A short buzz on phones that support it. */
export function tick(ms = 6) {
  if ('vibrate' in navigator) navigator.vibrate(ms);
}

/**
 * Touch handlers for the scatter SVG. Vertical swipes scroll the page. Sideways drags and holds scrub
 * between points and pin the last one. Taps pin, unpin, or step through overlapping models.
 */
export function useTouchScrub(points: readonly ScatterPoint[], cluster: readonly ScatterPoint[], selection: ChartSelection) {
  const gesture = useRef<Gesture>({ kind: 'idle' });

  function enter(next: Gesture) {
    if (gesture.current.kind === 'pending') clearTimeout(gesture.current.timer);
    gesture.current = next;
  }
  function locate({ currentTarget, changedTouches }: TouchEvent<SVGSVGElement>) {
    const box = currentTarget.getBoundingClientRect();
    return { x: changedTouches[0]!.clientX - box.left, y: changedTouches[0]!.clientY - box.top };
  }
  function scrub(at: Position) {
    const current = gesture.current.kind === 'scrubbing' ? gesture.current.id : undefined;
    const id = nearestPoint(points, at, Infinity, current)?.row.id;
    if (!id || id === current) return;
    enter({ kind: 'scrubbing', id });
    selection.select({ kind: 'scrub', id });
    tick(current ? 6 : 10);
  }
  function cancel() {
    if (gesture.current.kind === 'scrubbing') selection.select({ kind: 'none' });
    enter({ kind: 'idle' });
  }
  /** Returns whether the tap did anything, so the browser can skip its synthetic click. */
  function tap(at: Position) {
    const { pinned } = selection;
    const pinnedPoint = points.find((point) => point.row.id === pinned?.id);
    if (pinnedPoint && cluster.length > 1 && nearestPoint([pinnedPoint], at, clusterRadius + 8)) {
      cycleCluster(cluster, selection);
      return true;
    }
    const hit = nearestPoint(points, at, tapRadius);
    if (hit) {
      selection.togglePin(hit.row.id);
      tick(10);
    } else selection.select({ kind: 'none' });
    return Boolean(hit ?? pinned);
  }

  return {
    onTouchStart(event: TouchEvent<SVGSVGElement>) {
      cancel();
      if (event.touches.length !== 1) return;
      const start = locate(event);
      enter({ kind: 'pending', ...start, timer: setTimeout(() => scrub(start), holdMs) });
    },
    onTouchMove(event: TouchEvent<SVGSVGElement>) {
      if (event.touches.length !== 1) return cancel();
      const point = locate(event);
      if (gesture.current.kind === 'pending') {
        const dx = Math.abs(point.x - gesture.current.x);
        const dy = Math.abs(point.y - gesture.current.y);
        if (Math.hypot(dx, dy) < slop) return;
        if (dy > dx * 1.15) enter({ kind: 'scrolling' });
        else scrub(point);
      }
      if (gesture.current.kind !== 'scrubbing') return;
      event.preventDefault();
      scrub(point);
    },
    onTouchEnd(event: TouchEvent<SVGSVGElement>) {
      const ended = gesture.current;
      enter({ kind: 'idle' });
      if (ended.kind === 'scrubbing') {
        event.preventDefault();
        selection.select({ kind: 'pin', id: ended.id });
      } else if (ended.kind === 'pending' && tap(locate(event))) event.preventDefault();
    },
    onTouchCancel: cancel,
  };
}
