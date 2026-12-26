import { expect, it } from 'vitest';
import { visibleChartRows } from '../chart-rows';
import { views } from '../chart-definitions';
import { frontierFamilies } from '../model-presentation';
import { models, visibleModels } from '../models';
import { defaults } from '../state';
import { measureScatterRows, scatterGeometry } from './scatter-geometry';
import { labLeaders, scatterLabels } from './scatter-labels';

type Segment = readonly [number, number, number, number];

function parsePathSegments(path: string): Segment[] {
  const segments: Segment[] = [];
  const commands = [...path.matchAll(/([MLHV])([^MLHV]*)/g)];
  let x = 0;
  let y = 0;
  for (const [, command, body] of commands) {
    const nums = body!.split(',').map(Number);
    if (command === 'M') {
      [x, y] = [nums[0]!, nums[1]!];
    } else if (command === 'L') {
      const [nx, ny] = [nums[0]!, nums[1]!];
      segments.push([x, y, nx, ny]);
      x = nx;
      y = ny;
    } else if (command === 'H') {
      const nx = nums[0]!;
      segments.push([x, y, nx, y]);
      x = nx;
    } else if (command === 'V') {
      const ny = nums[0]!;
      segments.push([x, y, x, ny]);
      y = ny;
    }
  }
  return segments;
}

function segmentPointDistance([ax, ay, bx, by]: Segment, px: number, py: number, skipStart = 0) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len <= skipStart) return Infinity;
  const sx = ax + (dx / len) * skipStart;
  const sy = ay + (dy / len) * skipStart;
  const sdx = bx - sx;
  const sdy = by - sy;
  const len2 = sdx * sdx + sdy * sdy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - sx) * sdx + (py - sy) * sdy) / len2));
  return Math.hypot(px - (sx + t * sdx), py - (sy + t * sdy));
}

function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function segmentsIntersect([x1, y1, x2, y2]: Segment, [x3, y3, x4, y4]: Segment) {
  const d1 = orient(x1, y1, x2, y2, x3, y3);
  const d2 = orient(x1, y1, x2, y2, x4, y4);
  const d3 = orient(x3, y3, x4, y4, x1, y1);
  const d4 = orient(x3, y3, x4, y4, x2, y2);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

it('chooses the best visible effort across families from each Frontier lab only', () => {
  const model = models.find((row) => frontierFamilies.includes(row.family))!;
  const rows = [
    { ...model, id: 'low', effortOrder: 20, cost: 1, intelligence: 60 },
    { ...model, id: 'high', effortOrder: 40, cost: 2, intelligence: 55 },
    { ...model, id: 'other', family: 'other', cost: 3, intelligence: 58 },
    { ...model, id: 'unmeasured', cost: null, intelligence: 70 },
    { ...model, id: 'outside', lab: 'outside', family: 'outside', cost: 1, intelligence: 80 },
  ];
  const winners = (selected: typeof rows) => {
    const { points } = scatterGeometry(measureScatterRows(selected, 'cost', false), 'cost', 343, 384, true, false);
    return labLeaders(points).map(({ row }) => row.id);
  };
  expect(winners(rows)).toEqual(['low']);
  expect(winners(rows.slice(1))).toEqual(['other']);
  expect(winners(rows.slice(3))).toEqual([]);
});

it('breaks equal scores by the horizontal measurement and then by ID regardless of input order', () => {
  const model = models.find((row) => frontierFamilies.includes(row.family))!;
  const points = ['a', 'b', 'c'].map((id) => ({
    x: 100, y: 50, row: { ...model, id, score: 60, value: id === 'a' ? 10 : 5 },
  }));
  expect(labLeaders(points)).toEqual([points[1]]);
  expect(labLeaders(points.toReversed())).toEqual([points[1]]);
});

const costView = views.find((v) => v.id === 'cost-intelligence')!;
const timeView = views.find((v) => v.id === 'time-intelligence')!;
const tokensView = views.find((v) => v.id === 'tokens-task')!;

it.each([
  ...[360, 375, 390, 480].map((phoneWidth) => ({ caseLabel: 'cost-intelligence', phoneWidth, view: costView, settings: defaults })),
  ...[360, 375, 390, 480].map((phoneWidth) => ({ caseLabel: 'time-intelligence', phoneWidth, view: timeView, settings: defaults })),
  ...[360, 375, 390].map((phoneWidth) => ({ caseLabel: 'tokens-task', phoneWidth, view: tokensView, settings: defaults })),
  { caseLabel: 'cost-intelligence subscription', phoneWidth: 360, view: costView, settings: { ...defaults, pricingMode: 'subscription' as const } },
  { caseLabel: 'tokens-task max reasoning', phoneWidth: 360, view: tokensView, settings: { ...defaults, excluded: ['none'] } },
  { caseLabel: 'tokens-task max reasoning', phoneWidth: 375, view: tokensView, settings: { ...defaults, excluded: ['none'] } },
])('fits leaders and routes clear leader lines on $caseLabel at $phoneWidth px', ({ phoneWidth, view, settings }) => {
  const width = phoneWidth - 32;
  const selected = visibleModels(settings.selected, []);
  const rows = measureScatterRows(visibleChartRows(selected, view, settings), view.metric, false);
  const geometry = scatterGeometry(rows, view.metric, width, Math.floor(width * 1.12), true, false, false);
  const labels = scatterLabels(geometry, width);
  const labs = new Set(selected.filter((row) => frontierFamilies.includes(row.family)).map((row) => row.lab));
  const endpoints = new Set(geometry.series.map((entry) => entry.rows.at(-1)?.id));
  const radiusOf = (id: string) => (endpoints.has(id) ? 7.6 : 5.3);

  expect(labels.map(({ point }) => point.row.lab).sort()).toEqual([...labs].sort());
  const allSegments = labels.map((label) => parsePathSegments(label.path));

  for (const [i, label] of labels.entries()) {
    const { x, y, halfWidth, point } = label;
    expect(x - halfWidth).toBeGreaterThanOrEqual(geometry.left);
    expect(x + halfWidth).toBeLessThanOrEqual(width - 12);
    expect(y).toBeGreaterThan(9);
    expect(y).toBeLessThan(geometry.bottom - 9);
    for (const dot of geometry.points) {
      expect(Math.abs(dot.x - x) > halfWidth + 7 || Math.abs(dot.y - y) >= 16).toBe(true);
    }
    for (const other of labels.slice(i + 1)) {
      expect(Math.abs(other.x - x) > halfWidth + other.halfWidth || Math.abs(other.y - y) >= 18).toBe(true);
    }

    const segments = allSegments[i]!;
    expect(segments.length).toBeGreaterThan(0);
    const selfRadius = radiusOf(point.row.id);
    for (const dot of geometry.points) {
      if (dot.row.id === point.row.id) continue;
      const dotRadius = radiusOf(dot.row.id);
      for (const [segIndex, seg] of segments.entries()) {
        const dist = segmentPointDistance(seg, dot.x, dot.y, segIndex === 0 ? selfRadius : 0);
        expect(dist, `${label.name} leader vs ${dot.row.id} at ${phoneWidth}px`).toBeGreaterThan(dotRadius);
      }
    }
    for (const otherSegments of allSegments.slice(i + 1)) {
      for (const seg of segments) {
        for (const otherSeg of otherSegments) {
          expect(segmentsIntersect(seg, otherSeg)).toBe(false);
        }
      }
    }
  }
});

it('routes a leader line around a nearby obstacle dot and keeps right-edge padding on narrow charts', () => {
  const frontier = models.find((row) => frontierFamilies.includes(row.family))!;
  const width = 328;
  const leader = {
    ...frontier,
    id: 'leader',
    name: 'GPT-6.3 Astra',
    effortOrder: 40,
    cost: 4,
    intelligence: 59,
  };
  // Sits directly on the leader's default straight-up segment (clear of the label box above it).
  const obstacle = {
    ...frontier,
    id: 'obstacle',
    name: 'Obstacle',
    lab: 'outside',
    family: 'obstacle',
    effortOrder: 20,
    cost: 4,
    intelligence: 61,
  };
  const rightEdge = {
    ...frontier,
    id: 'right-edge',
    name: 'Gemini 4 Neon',
    lab: models.find((row) => frontierFamilies.includes(row.family) && row.lab !== frontier.lab)!.lab,
    family: 'right-edge',
    effortOrder: 40,
    cost: 12,
    intelligence: 60,
  };
  const rows = measureScatterRows([leader, obstacle, rightEdge], 'cost', false);
  const geometry = scatterGeometry(rows, 'cost', width, Math.floor(width * 1.12), true, false, false);
  const labels = scatterLabels(geometry, width);
  const rightLabel = labels.find((l) => l.point.row.id === 'right-edge')!;
  expect(rightLabel).toBeDefined();
  expect(rightLabel.x + rightLabel.halfWidth).toBeLessThanOrEqual(width - 12);

  const leaderLabel = labels.find((l) => l.point.row.id === 'leader')!;
  const leaderPt = geometry.points.find((p) => p.row.id === 'leader')!;
  const obstaclePt = geometry.points.find((p) => p.row.id === 'obstacle')!;
  expect(leaderLabel).toBeDefined();
  // Confirm obstacle sits directly between leader and its default centered-above label, forcing rerouting.
  expect(Math.abs(obstaclePt.x - leaderPt.x)).toBeLessThan(1);
  expect(leaderPt.y - obstaclePt.y).toBeGreaterThan(10);
  expect(leaderPt.y - obstaclePt.y).toBeLessThan(26);
  expect(leaderLabel.x).not.toBeCloseTo(leaderPt.x, 1);
  const segments = parsePathSegments(leaderLabel.path);
  for (const [index, seg] of segments.entries()) {
    expect(segmentPointDistance(seg, obstaclePt.x, obstaclePt.y, index === 0 ? 7.6 : 0)).toBeGreaterThan(7.6);
  }
});
