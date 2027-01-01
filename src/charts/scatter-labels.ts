import { shortName } from '../formatModel';
import { notableLabs } from '../model-presentation';
import type { ScatterGeometry, ScatterPoint } from './scatter-geometry';

type Position = { x: number; y: number };
type Label = {
  point: ScatterPoint;
  name: string;
  x: number;
  y: number;
  halfWidth: number;
  /** The leader line, from the dot to the edge of the name. */
  line: readonly [from: Position, turn: Position, end: Position];
};

/** Offsets from the dot to the near edge of the name, in order of preference. A zero `dx` centers the name over the dot. */
const offsets = [
  { dx: 0, dy: -36 },
  ...[-18, -11, -7, 12, 20, 32, 52, -48].flatMap((dy) =>
    Array.from({ length: 9 }, (_, step) => 24 + step * 11).flatMap((dx) => [{ dx: -dx, dy }, { dx, dy }])),
  { dx: 0, dy: 30 },
];
/** Where the line turns level, as a share of its width. */
const bends = [0.5, 0.35, 0.65, 0.78, 0.9, 1, 0];

/** Points along a line, close enough together to notice what it touches. */
const samples = ([from, turn, end]: Label['line']) => [{ from, to: turn }, { from: turn, to: end }].flatMap(({ from, to }) => {
  const steps = Math.ceil(Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) / 4);
  return Array.from({ length: steps }, (_, step) => ({ x: from.x + ((to.x - from.x) * (step + 1)) / steps, y: from.y + ((to.y - from.y) * (step + 1)) / steps }));
});

/** How far a line runs into a dot. */
function overlap(line: readonly Position[], dot: Position) {
  const squared = Math.min(...line.map((at) => (at.x - dot.x) ** 2 + (at.y - dot.y) ** 2));
  return squared < 49 ? 7 - Math.sqrt(squared) : 0;
}

const inside = ({ x, y, halfWidth }: Label, at: Position) => Math.abs(at.x - x) < halfWidth && Math.abs(at.y - y) < 9;

/** Whether either label's line runs through the other label or its line. */
function tangled(a: Label, b: Label) {
  const [lineA, lineB] = [samples(a.line), samples(b.line)];
  return lineA.some((at) => inside(b, at)) || lineB.some((at) => inside(a, at) || lineA.some((other) => (other.x - at.x) ** 2 + (other.y - at.y) ** 2 < 25));
}

/** Every way to name a point without covering a nearby dot or another name, in order of preference. */
function* placements(point: ScatterPoint, near: readonly ScatterPoint[], placed: readonly Label[], { left, bottom, width }: ScatterGeometry): Generator<Label> {
  const name = shortName(point.row);
  const halfWidth = Math.ceil(name.length * 3.5) + 2;
  const right = width - 12;
  for (const { dx, dy } of offsets) {
    const y = Math.max(12, point.y + dy);
    const x = dx ? point.x + dx + Math.sign(dx) * halfWidth : Math.max(left + halfWidth, Math.min(right - halfWidth, point.x));
    if (x - halfWidth < left || x + halfWidth > right || y > bottom - 11) continue;
    if (near.some((dot) => Math.abs(dot.x - x) < halfWidth + 10 && Math.abs(dot.y - y) < 16)) continue;
    if (placed.some((label) => Math.abs(label.x - x) < halfWidth + label.halfWidth + 6 && Math.abs(label.y - y) < 18)) continue;
    const end = dx ? { x: point.x + dx, y } : { x, y: y + Math.sign(point.y - y) * 10 };
    const turns = dx ? [...bends.map((bend) => ({ x: point.x + dx * bend, y })), ...[12, 20].map((run) => ({ x: point.x + Math.sign(dx) * run, y: point.y }))] : [end];
    for (const turn of turns) yield { point, name, x, y, halfWidth, line: [point, turn, end] };
  }
}

/** Place each name where its line runs through the fewest dots and lines. Earlier points choose first. */
function place(leaders: readonly ScatterPoint[], geometry: ScatterGeometry) {
  const labels: Label[] = [];
  let clutter = 0;
  for (const point of leaders) {
    const near = geometry.points.filter((dot) => Math.abs(dot.y - point.y) < 80);
    // A dot on top of this one is in the way of every line.
    const dots = near.filter((dot) => Math.abs(dot.x - point.x) < 120 && Math.hypot(dot.x - point.x, dot.y - point.y) > 7);
    let best: { label: Label; clutter: number } | undefined;
    for (const label of placements(point, near, labels, geometry)) {
      const line = samples(label.line);
      const crossed = dots.reduce((sum, dot) => sum + overlap(line, dot), 0);
      if (best && crossed >= best.clutter) continue;
      const total = crossed + labels.filter((other) => tangled(label, other)).length * 50;
      if (!best || total < best.clutter) best = { label, clutter: total };
      if (total < 1) break;
    }
    if (best) labels.push(best.label);
    clutter += best?.clutter ?? 500;
  }
  return { labels, clutter };
}

/** Name the best model of each frontier lab next to its dot on phones. */
export function scatterLabels(geometry: ScatterGeometry): Label[] {
  const byScore = geometry.points.toSorted((a, b) => b.row.score - a.row.score || a.row.value - b.row.value);
  const leaders = [...Map.groupBy(byScore, (point) => point.row.lab)].flatMap(([lab, [best]]) => (best && notableLabs.has(lab) ? [best] : []));
  let best: ReturnType<typeof place> = { labels: [], clutter: Infinity };
  // A name can take the only free space next to another, so let each point choose first until every name has a clear place.
  for (const first of leaders) {
    const attempt = place([first, ...leaders.filter((point) => point !== first)], geometry);
    if (attempt.clutter < best.clutter) best = attempt;
    if (best.clutter < 4) break;
  }
  return best.labels;
}
