import { expect, it } from 'vitest';
import { visibleChartRows } from '../chart-rows';
import { views } from '../chart-definitions';
import { frontierFamilies } from '../model-presentation';
import { models, visibleModels } from '../models';
import { defaults } from '../state';
import { measureScatterRows, scatterGeometry } from './scatter-geometry';
import { labLeaders, scatterLabels } from './scatter-labels';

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

it.each([
  ...[360, 375, 390, 480].map((phoneWidth) => ({ phoneWidth, view: views[0], settings: defaults })),
  { phoneWidth: 375, view: views.find((v) => v.id === 'tokens-task')!, settings: { ...defaults, excluded: ['none'] } },
])('fits the leaders on $view.id without covering dots at $phoneWidth px', ({ phoneWidth, view, settings }) => {
  const width = phoneWidth - 32;
  const selected = visibleModels(settings.selected, []);
  const rows = measureScatterRows(visibleChartRows(selected, view, settings), view.metric, false);
  const geometry = scatterGeometry(rows, view.metric, width, Math.floor(width * 1.12), true, false, false);
  const labels = scatterLabels(geometry, width);
  const labs = new Set(selected.filter((row) => frontierFamilies.includes(row.family)).map((row) => row.lab));
  expect(labels.map(({ point }) => point.row.lab).sort()).toEqual([...labs].sort());
  for (const [i, label] of labels.entries()) {
    const { x, y, halfWidth } = label;
    expect(x - halfWidth).toBeGreaterThanOrEqual(geometry.left);
    expect(x + halfWidth).toBeLessThan(width);
    expect(y).toBeGreaterThan(9);
    expect(y).toBeLessThan(geometry.bottom - 9);
    for (const dot of geometry.points) {
      expect(Math.abs(dot.x - x) > halfWidth + 7 || Math.abs(dot.y - y) >= 16).toBe(true);
    }
    for (const other of labels.slice(i + 1)) {
      expect(Math.abs(other.x - x) > halfWidth + other.halfWidth || Math.abs(other.y - y) >= 18).toBe(true);
    }
  }
});
