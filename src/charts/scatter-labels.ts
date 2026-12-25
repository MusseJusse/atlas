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

export function scatterLabels({ points, left, bottom }: ScatterGeometry, width: number) {
  const labels: Label[] = [];
  const leaders = labLeaders(points);
  for (const point of leaders) {
    const name = shortName(point.row);
    // Allow for wide glyphs and the outline around 12px text.
    const halfWidth = Math.ceil(name.length * 3.5) + 2;
    const { x: px, y: py } = point;
    const center = Math.max(left + halfWidth, Math.min(width - halfWidth - 4, px));
    const positions = [];

    // Leave the space above a tight pair for the point closest to the right edge.
    if (leaders.some((p) => p.x > px && p.x - px < 80 && Math.abs(p.y - py) < 24)) {
      positions.push({ x: px - halfWidth - 54, y: Math.max(11, py - 18) });
    }
    positions.push({ x: center, y: Math.max(12, py - 36) });
    // Search nearby rows before giving up a label. Never displace a higher scorer.
    for (const dy of [-18, -7, 12, 32, 52, -48]) {
      for (let gap = 24; gap <= 112; gap += 8) {
        positions.push({ x: px - halfWidth - gap, y: py + dy }, { x: px + halfWidth + gap, y: py + dy });
      }
    }
    positions.push({ x: center, y: py + 30 });

    const spot = positions.find(({ x, y }) =>
      x - halfWidth >= left && x + halfWidth <= width - 4 && y >= 11 && y <= bottom - 11 &&
      !points.some((p) => Math.abs(p.x - x) < halfWidth + 10 && Math.abs(p.y - y) < 16) &&
      !labels.some((l) => Math.abs(l.x - x) < halfWidth + l.halfWidth + 6 && Math.abs(l.y - y) < 18),
    );
    if (!spot) continue;
    const { x, y } = spot;
    const side = Math.sign(x - px);
    const elbow = Math.min(Math.abs(x - px) - halfWidth - 4, Math.abs(y - py) + 14);
    const path = x === center
      ? `M${px},${py}L${x},${y + Math.sign(py - y) * 10}`
      : `M${px},${py}L${px + side * elbow},${y}H${x - side * halfWidth}`;
    labels.push({ point, name, x, y, halfWidth, path });
  }
  return labels;
}
