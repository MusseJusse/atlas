import { shortName } from '../formatModel';
import type { ScatterRow } from './scatter-geometry';

type Spot = { x: number; y: number };
type Label = Spot & { text: string; width: number; anchor: Spot & { row: ScatterRow }; size: number };
type Series = { id: string; rows: ScatterRow[] };

const directions = [
  [0, -1], [1, -1], [-1, -1], [1, 1], [-1, 1], [0, 1], [1, 0], [-1, 0],
  [0.6, -1], [-0.6, -1], [0.6, 1], [-0.6, 1],
] as const;

function between(a: Spot, b: Spot, spacing: number) {
  const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / spacing);
  return Array.from({ length: steps - 1 }, (_, i) => ({
    x: a.x + (b.x - a.x) * (i + 1) / steps,
    y: a.y + (b.y - a.y) * (i + 1) / steps,
  }));
}

/** Try short leaders beside the actual data. If any name won't fit, keep the whole legend together. */
export function placeScatterLabels(
  series: Series[],
  x: (value: number) => number,
  y: (value: number) => number,
  left: number,
  right: number,
  bottom: number,
) {
  if (series.length > 14 || series.some(({ rows }) => rows[0]!.codingAgent)) return null;
  const compact = right - left < 600;
  const size = compact ? 12 : 14;
  const labels = new Map<string, Label>();
  const names = new Set<string>();
  const obstacles: Spot[] = [];
  const paths = series.map(({ rows, id }) => {
    const points = rows.map((row) => ({ x: x(row.value), y: y(row.score), row }));
    // Sample the segments as well as the markers so text never sits on a line.
    points.forEach((point, index) => {
      obstacles.push(point);
      const previous = points[index - 1];
      if (previous) obstacles.push(...between(previous, point, 10));
    });
    const name = shortName(rows[0]!);
    const text = compact ? name.replace(/^GPT-[\d.]+ |^Gemini \d+ | \d+\.\d+$/g, '') : name;
    return { id, points, text };
  });

  const markers = paths.flatMap((path) => path.points);
  for (const { id, points, text } of paths) {
    const placed = [...labels.values()];
    if (names.has(text)) return null;
    names.add(text);
    const width = Math.ceil(text.length * size * 0.59) + 6;
    // Prefer an endpoint unless the leader would point into a cluster of markers.
    const crowded = (point: Spot) => markers.some((p) => p !== point && Math.hypot(p.x - point.x, p.y - point.y) < 15);
    const anchors = [points.at(-1)!, ...points.slice(0, -1)].sort((a, b) => Number(crowded(a)) - Number(crowded(b)));
    let best: Label | undefined;
    search: for (const distance of [28, 46, 64]) {
      for (const anchor of anchors) {
        for (const [dx, dy] of directions) {
          // At the plot edge, tuck an upwards or downwards label just inside the margin.
          const cx = dx === 0
            ? Math.min(right + 16 - width / 2, Math.max(left + width / 2, anchor.x))
            : anchor.x + dx * (width / 2 + distance * 0.6);
          const cy = anchor.y + dy * distance;
          if (cx - width / 2 < left || cx + width / 2 > right + 16 || cy < 14 || cy > bottom - 12) continue;
          if (obstacles.some((p) => Math.abs(cx - p.x) < width / 2 + 8 && Math.abs(cy - p.y) < 20)) continue;
          if (placed.some((p) => Math.abs(cx - p.x) < (width + p.width) / 2 + 6 && Math.abs(cy - p.y) < 26)) continue;
          // Keep leaders clear of other markers and names in either placement order.
          const leader = between(anchor, { x: cx, y: cy }, 5);
          if (leader.some(({ x, y }) =>
            markers.some((p) => p !== anchor && Math.hypot(x - p.x, y - p.y) < 5) ||
            placed.some((p) => Math.abs(x - p.x) < p.width / 2 + 2 && Math.abs(y - p.y) < 12)
          )) continue;
          // In a dense plot a crossing may be unavoidable. Keep the shortest fallback.
          const candidate = { text, width, size, anchor, x: cx, y: cy };
          best ??= candidate;
          if (leader.slice(1).some((p) => obstacles.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 5))) continue;
          best = candidate;
          break search;
        }
      }
    }
    if (!best) return null;
    obstacles.push(...between(best.anchor, best, 5));
    labels.set(id, best);
  }
  return labels;
}
