import { expect, it } from 'vitest';
import { chartRows } from '../chart-rows';
import { defaultSelected } from '../default-selected';
import { notableLabs } from '../model-presentation';
import { models, selectedModels } from '../models';
import { views } from '../views';
import { measureScatterRows, scatterGeometry } from './scatter-geometry';
import { scatterLabels } from './scatter-labels';

const phone = (width: number) => ({ width, height: Math.floor(width * 1.12), table: true });
const cases = views.filter((view) => view.mode === 'scatter').flatMap((view) => [328, 343, 358, 398, 448].map((width) => ({ ...view, width })));

it.each(cases)('names the best model of every frontier lab without covering a dot, $id at $width px', ({ mode, metric, width }) => {
  const rows = chartRows(selectedModels(defaultSelected), { mode, metric }, { linear: false, excluded: ['none', 'max'] });
  const geometry = scatterGeometry(measureScatterRows(rows, metric, false), { ...phone(width), metric, linear: false });
  const labels = scatterLabels(geometry);
  expect(new Set(labels.map((label) => label.point.row.lab))).toEqual(notableLabs);
  for (const { point, x, y, halfWidth } of labels) {
    expect(point.row.score).toBe(Math.max(...rows.filter((row) => row.lab === point.row.lab && row[metric]).map((row) => row.intelligence ?? 0)));
    expect(x - halfWidth).toBeGreaterThanOrEqual(geometry.left);
    expect(x + halfWidth).toBeLessThanOrEqual(width - 12);
    expect(geometry.points.filter((dot) => Math.abs(dot.x - x) < halfWidth + 7 && Math.abs(dot.y - y) < 16)).toEqual([]);
    expect(labels.filter((other) => other.point !== point && Math.abs(other.x - x) < halfWidth + other.halfWidth && Math.abs(other.y - y) < 18)).toEqual([]);
  }
});

it('leads the line around a dot in its way', () => {
  const source = models.find((model) => notableLabs.has(model.lab))!;
  const rows = [{ ...source, id: 'best', cost: 4, intelligence: 59 }, { ...source, id: 'obstacle', lab: 'other', family: 'other', cost: 4, intelligence: 61 }];
  const [label] = scatterLabels(scatterGeometry(measureScatterRows(rows, 'cost', false), { ...phone(328), metric: 'cost', linear: false }));
  expect(label?.point.row.id).toBe('best');
  expect(label?.x).not.toBeCloseTo(label!.point.x, 0);
});
