import { visibleModelsFromStore } from '../catalog-store';
import { shortName } from '../formatModel';
import { frontierFamilies } from '../model-presentation';
import type { ScatterGeometry } from './scatter-geometry';
import type { ScatterPoint } from './touch-scrub';

// All scatter views reward a higher score and a lower horizontal measurement.
function rank(a: ScatterPoint, b: ScatterPoint) {
  return b.row.score - a.row.score || a.row.value - b.row.value || a.row.id.localeCompare(b.row.id);
}

/** Frontier defines the labs. Any visible model or reasoning level from those labs can win. */
export function labLeaders(points: readonly ScatterPoint[]) {
  const labs = new Set(visibleModelsFromStore(frontierFamilies).map((row) => row.lab));
  const best = new Map<string, ScatterPoint>();
  for (const point of points) {
    const { lab } = point.row;
    if (!labs.has(lab)) continue;
    const prev = best.get(lab);
    if (!prev || rank(point, prev) < 0) best.set(lab, point);
  }
  return [...best.values()].sort(rank);
}

type Label = { point: ScatterPoint; name: string; x: number; y: number; halfWidth: number; path: string };
type Segment = readonly [number, number, number, number];
type LabelBox = { x: number; y: number; halfWidth: number };
type PlacedLabel = Label & { segments: readonly Segment[] };

const RIGHT_MARGIN = 12;

function segmentPointDistance(
  [ax, ay, bx, by]: Segment,
  px: number,
  py: number,
  skipStart = 0,
) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = Math.hypot(dx, dy);
  if (length <= skipStart) return Infinity;
  const sx = ax + (dx / length) * skipStart;
  const sy = ay + (dy / length) * skipStart;
  const sdx = bx - sx;
  const sdy = by - sy;
  const len2 = sdx * sdx + sdy * sdy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - sx) * sdx + (py - sy) * sdy) / len2));
  return Math.hypot(px - (sx + t * sdx), py - (sy + t * sdy));
}

function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function onSegment(ax: number, ay: number, bx: number, by: number, px: number, py: number) {
  return (
    px >= Math.min(ax, bx) - 1e-6 &&
    px <= Math.max(ax, bx) + 1e-6 &&
    py >= Math.min(ay, by) - 1e-6 &&
    py <= Math.max(ay, by) + 1e-6
  );
}

function segmentsIntersect([x1, y1, x2, y2]: Segment, [x3, y3, x4, y4]: Segment) {
  const d1 = orient(x1, y1, x2, y2, x3, y3);
  const d2 = orient(x1, y1, x2, y2, x4, y4);
  const d3 = orient(x3, y3, x4, y4, x1, y1);
  const d4 = orient(x3, y3, x4, y4, x2, y2);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return (
    (d1 === 0 && onSegment(x1, y1, x2, y2, x3, y3)) ||
    (d2 === 0 && onSegment(x1, y1, x2, y2, x4, y4)) ||
    (d3 === 0 && onSegment(x3, y3, x4, y4, x1, y1)) ||
    (d4 === 0 && onSegment(x3, y3, x4, y4, x2, y2))
  );
}

function segmentHitsLabel(segment: Segment, box: LabelBox) {
  const [x1, y1, x2, y2] = segment;
  const hw = Math.max(8, box.halfWidth - 3);
  const minX = box.x - hw;
  const maxX = box.x + hw;
  const minY = box.y - 7;
  const maxY = box.y + 7;
  if (Math.max(x1, x2) < minX || Math.min(x1, x2) > maxX || Math.max(y1, y2) < minY || Math.min(y1, y2) > maxY) {
    return false;
  }
  if ((x1 >= minX && x1 <= maxX && y1 >= minY && y1 <= maxY) || (x2 >= minX && x2 <= maxX && y2 >= minY && y2 <= maxY)) {
    return true;
  }
  return (
    segmentsIntersect(segment, [minX, minY, maxX, minY]) ||
    segmentsIntersect(segment, [maxX, minY, maxX, maxY]) ||
    segmentsIntersect(segment, [maxX, maxY, minX, maxY]) ||
    segmentsIntersect(segment, [minX, maxY, minX, minY])
  );
}

function candidateRoutes(px: number, py: number, x: number, y: number, halfWidth: number, centered: boolean) {
  if (centered) {
    const ay = y + Math.sign(py - y) * 10;
    return [{ path: `M${px},${py}L${x},${ay}`, segments: [[px, py, x, ay]] as readonly Segment[], penalty: 0 }];
  }
  const side = Math.sign(x - px);
  const ax = x - side * halfWidth;
  const span = Math.abs(ax - px);
  const dy = Math.abs(y - py);
  const routes: { path: string; segments: readonly Segment[]; penalty: number }[] = [];

  // Default angled-then-horizontal elbow.
  const defaultElbow = Math.min(span - 4, dy + 14);
  if (defaultElbow > 0) {
    const ex = px + side * defaultElbow;
    routes.push({
      path: `M${px},${py}L${ex},${y}H${ax}`,
      segments: [[px, py, ex, y], [ex, y, ax, y]],
      penalty: 0,
    });
  }
  // Alternate elbow positions and direct diagonal so leaders can thread cleanly past nearby dots.
  for (const frac of [0.35, 0.5, 0.65, 0.78, 0.9, 1]) {
    const elbow = Math.max(4, span * frac);
    if (elbow >= span - 0.5) {
      routes.push({ path: `M${px},${py}L${ax},${y}`, segments: [[px, py, ax, y]], penalty: 0.35 });
    } else if (Math.abs(elbow - defaultElbow) > 1.5) {
      const ex = px + side * elbow;
      routes.push({
        path: `M${px},${py}L${ex},${y}H${ax}`,
        segments: [[px, py, ex, y], [ex, y, ax, y]],
        penalty: 0.2,
      });
    }
  }
  // Horizontal-first elbow when an obstacle sits directly above/below the exit diagonal.
  for (const run of [12, 16, 20]) {
    if (run >= span - 6) continue;
    const ex = px + side * run;
    routes.push({
      path: `M${px},${py}H${ex}L${ax},${y}`,
      segments: [[px, py, ex, py], [ex, py, ax, y]],
      penalty: 0.45,
    });
  }
  // Vertical-first elbow for labels placed cleanly above or below a dense cluster.
  if (dy >= 10) {
    routes.push({
      path: `M${px},${py}V${y}H${ax}`,
      segments: [[px, py, px, y], [px, y, ax, y]],
      penalty: 0.55,
    });
  }
  return routes;
}

export function scatterLabels({ points, left, bottom, series }: ScatterGeometry, width: number): Label[] {
  const labels: PlacedLabel[] = [];
  const leaders = labLeaders(points);
  const endpoints = new Set(series.map((entry) => entry.rows.at(-1)?.id));
  const pointRadius = (point: ScatterPoint) => (endpoints.has(point.row.id) ? 7.6 : 5.3);
  const maxRight = width - RIGHT_MARGIN;

  for (const [leaderIndex, point] of leaders.entries()) {
    const name = shortName(point.row);
    // Allow for wide glyphs and the outline around 12px text.
    const halfWidth = Math.ceil(name.length * 3.5) + 2;
    const { x: px, y: py } = point;
    const center = Math.max(left + halfWidth, Math.min(maxRight - halfWidth, px));
    const rightPeers = leaders.filter((p) => p.x > px && p.x - px < 80 && Math.abs(p.y - py) < 24);
    const unplacedRightmostPeer = leaders
      .slice(leaderIndex + 1)
      .filter((p) => p.x > px && p.x - px < 80 && Math.abs(p.y - py) < 24)
      .reduce<ScatterPoint | null>((bestPeer, peer) => (!bestPeer || peer.x > bestPeer.x ? peer : bestPeer), null);
    const reserved: LabelBox[] = unplacedRightmostPeer
      ? (() => {
          const rhw = Math.ceil(shortName(unplacedRightmostPeer.row).length * 3.5) + 2;
          return [{
            x: Math.max(left + rhw, Math.min(maxRight - rhw, unplacedRightmostPeer.x)),
            y: Math.max(12, unplacedRightmostPeer.y - 36),
            halfWidth: rhw,
          }];
        })()
      : [];
    const positions: { x: number; y: number; centered: boolean }[] = [];

    // Leave the space above a tight pair for the point closest to the right edge.
    if (rightPeers.length > 0) {
      positions.push({ x: px - halfWidth - 54, y: Math.max(11, py - 18), centered: false });
    }
    positions.push({ x: center, y: Math.max(12, py - 36), centered: true });
    // Search nearby rows before giving up a label. Never displace a higher scorer.
    for (const dy of [-18, -11, -7, 12, 20, 32, 52, -48]) {
      for (let gap = 24; gap <= 112; gap += 8) {
        positions.push(
          { x: px - halfWidth - gap, y: py + dy, centered: false },
          { x: px + halfWidth + gap, y: py + dy, centered: false },
        );
      }
    }
    positions.push({ x: center, y: py + 30, centered: true });

    const selfRadius = pointRadius(point);
    let best: (PlacedLabel & { cost: number }) | null = null;

    for (let index = 0; index < positions.length; index++) {
      if (best && best.cost <= index) break;
      const { x, y, centered } = positions[index]!;
      if (x - halfWidth < left || x + halfWidth > maxRight || y < 11 || y > bottom - 11) continue;
      if (points.some((p) => Math.abs(p.x - x) < halfWidth + 10 && Math.abs(p.y - y) < 16)) continue;
      if (labels.some((l) => Math.abs(l.x - x) < halfWidth + l.halfWidth + 6 && Math.abs(l.y - y) < 18)) continue;
      const box = { x, y, halfWidth };
      if (labels.some((l) => l.segments.some((s) => segmentHitsLabel(s, box)))) continue;
      const overlapsReserved = reserved.some(
        (r) => Math.abs(r.x - x) < halfWidth + r.halfWidth + 6 && Math.abs(r.y - y) < 18,
      );

      for (const route of candidateRoutes(px, py, x, y, halfWidth, centered)) {
        if (labels.some((l) => route.segments.some((s) => segmentHitsLabel(s, l)))) continue;
        const crossesLeader = labels.some((l) =>
          l.segments.some((ls) => route.segments.some((s) => segmentsIntersect(s, ls))),
        );
        const hitsReserved = overlapsReserved || reserved.some((r) => route.segments.some((s) => segmentHitsLabel(s, r)));
        let clearance = Infinity;
        for (const other of points) {
          if (other === point) continue;
          const radius = pointRadius(other);
          for (let i = 0; i < route.segments.length; i++) {
            const dist = segmentPointDistance(route.segments[i]!, other.x, other.y, i === 0 ? selfRadius : 0) - radius;
            if (dist < clearance) clearance = dist;
          }
        }
        const tier = crossesLeader ? 4 : clearance < 0 ? 3 : hitsReserved || clearance < 0.7 ? 2 : clearance < 2.5 ? 1 : 0;
        const cost = tier === 0
          ? index + route.penalty
          : tier * 1000 - Math.min(clearance, 3) * 20 + index * 0.15 + route.penalty * 2;
        if (!best || cost < best.cost) {
          best = { point, name, x, y, halfWidth, path: route.path, segments: route.segments, cost };
        }
      }
    }

    if (best) labels.push(best);
  }
  return labels.map(({ point, name, x, y, halfWidth, path }) => ({ point, name, x, y, halfWidth, path }));
}
