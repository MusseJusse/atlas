import { expect, it } from 'vitest';
import { defaultSelected } from '../default-selected';
import { models, visibleModels, type Model } from '../models';
import { barDomain, linearScale, logScale } from '../scales';
import { scatterDomain } from '../scatter-data';
import { barGeometry, combinedBarWidth, separateBarWidth, valueLabelWidth } from './bar-geometry';
import { measureRows, measureScatterRows, scatterGeometry } from './scatter-geometry';

const base: Model = { ...models[0]!, name: 'Model' };
function model(id: string, family: string, cost: number | null, intelligence = 40): Model {
  return { ...base, id, family, cost, intelligence };
}
it('prepares only measured rows, preserving zero and signed scores', () => {
  const signed = { ...base, intelligence: -88.6 };
  expect(measureRows([model('null', 'a', null), model('free', 'a', 0)], 'cost').map((row) => row.value)).toEqual([0]);
  expect(measureRows([signed], 'intelligence')[0]?.value).toBe(-88.6);
});

it.each([false, true])('keeps scatter coordinates, frontier and family paths on their existing scales, linear=%s', (linear) => {
  const source = [
    model('free', 'free', 0, 35),
    model('small', 'a', 0.2, 40),
    { ...model('large', 'a', 1, 60), effortOrder: 60 },
    model('dominated', 'b', 2, 30),
    model('null', 'c', null),
    { ...model('no-score', 'c', 1), intelligence: null },
  ];
  const rows = measureScatterRows(source, 'cost', linear);
  expect(rows.some((row) => row.id === 'free')).toBe(linear);
  expect(rows.some((row) => row.id === 'null' || row.id === 'no-score')).toBe(false);
  const original = structuredClone(rows);
  for (const width of [390, 960]) {
    const geometry = scatterGeometry(rows, 'cost', width, 640, true, linear);
    const left = width < 600 ? 46 : 64;
    const right = width - (width < 600 ? 24 : 360);
    const domain = scatterDomain(rows, 'cost', linear);
    const reference = linear ? linearScale(domain, [left, right], { nice: true }) : logScale(domain, [left, right]);
    for (const row of rows) expect(geometry.x(row.value)).toBe(reference(row.value));
    expect([...geometry.frontierIds]).toEqual(linear ? ['free', 'small', 'large'] : ['small', 'large']);
    const family = geometry.series.find((series) => series.family === 'a')!;
    expect(geometry.path(family.rows)).toBe(family.rows.map((row, index) => `${index ? 'L' : 'M'}${reference(row.value)},${geometry.y(row.score)}`).join(''));
    expect(geometry.labels.map((row) => row.id)).toEqual(linear ? ['large', 'free', 'dominated'] : ['large', 'dominated']);
  }
  expect(rows).toEqual(original);
});
it('shows the highest visible reasoning level even when a lower one scores better', () => {
  const rows = measureScatterRows([
    { ...model('high', 'a', 2, 53), effortOrder: 40 },
    { ...model('low', 'a', 1, 54), effortOrder: 20 },
    { ...model('max', 'a', null, 55), effortOrder: 60 },
    model('other', 'b', 1.5, 53.5),
  ], 'cost', false);
  for (const width of [375, 1100]) {
    const geometry = scatterGeometry(rows, 'cost', width, 540, true, false);
    expect(geometry.labels.map((row) => row.id)).toEqual(['other', 'high']);
    expect(geometry.connectors).toBe(width === 1100);
  }
});

it.each([375, 1100])('labels a log axis too narrow for any round tick, width=%s', (width) => {
  const rows = measureScatterRows([model('low', 'a', 0.75), model('high', 'a', 0.85)], 'cost', false);
  expect(scatterGeometry(rows, 'cost', width, 540, true, false).logTicks.length).toBeGreaterThan(1);
});

it.each(['cost', 'tokens', 'time'] as const)(
  'places collision-free direct scatter plot labels when connectors are absent, metric=%s',
  (metric) => {
    const defaultRows = measureScatterRows(
      visibleModels(defaultSelected, ['none', 'max']),
      metric,
      false,
    );
    // Desktop with connectors uses the side-by-side table leader lines instead of duplicate inline plot labels.
    expect(scatterGeometry(defaultRows, metric, 1360, 760, true, false, false).plotLabels).toEqual([]);

    for (const [width, height] of [[328, 394], [343, 412], [358, 430], [700, 420]] as const) {
      const geo = scatterGeometry(defaultRows, metric, width, height, true, false, false);
      expect(geo.connectors).toBe(false);
      expect(geo.plotLabels.length).toBeGreaterThanOrEqual(4);
      expect(geo.plotLabels.length).toBeLessThanOrEqual(width < 600 ? 6 : 8);

      // Every label stays inside the plot bounds, avoids every point, and avoids every other label.
      for (const [index, label] of geo.plotLabels.entries()) {
        expect(label.box.left).toBeGreaterThanOrEqual(geo.left + 4);
        expect(label.box.right).toBeLessThanOrEqual(width - 8);
        expect(label.box.top).toBeGreaterThanOrEqual(6);
        expect(label.box.bottom).toBeLessThanOrEqual(geo.bottom - 6);
        for (const other of geo.plotLabels.slice(index + 1)) {
          const separated =
            label.box.right + 6 <= other.box.left ||
            other.box.right + 6 <= label.box.left ||
            label.box.bottom + 4 <= other.box.top ||
            other.box.bottom + 4 <= label.box.top;
          expect(separated).toBe(true);
        }
        for (const pt of geo.points) {
          const nearestX = Math.max(label.box.left, Math.min(pt.x, label.box.right));
          const nearestY = Math.max(label.box.top, Math.min(pt.y, label.box.bottom));
          expect(Math.hypot(pt.x - nearestX, pt.y - nearestY)).toBeGreaterThanOrEqual(6.49);
        }
      }
    }

    // With frontier filter enabled, only Pareto-frontier endpoints get direct labels.
    const frontierGeo = scatterGeometry(defaultRows, metric, 358, 430, true, false, true);
    expect(frontierGeo.plotLabels.length).toBeGreaterThan(0);
    expect(frontierGeo.plotLabels.every((label) => frontierGeo.frontierIds.has(label.row.id))).toBe(true);
  },
);

it('keeps negative bars below zero, reserves label space and avoids overlapping value labels', () => {
  const rows = measureRows([-88.6, -88.6, 0, 46.4].map((intelligence, i) => ({
    ...base, id: `signed-${i}`, family: 'signed', intelligence, effortOrder: i,
  })), 'intelligence');
  const original = structuredClone(rows);
  const geometry = barGeometry(rows, 'intelligence', 320, 640, true, false);
  const reference = linearScale(barDomain(rows.map((row) => row.value), 0.15), [640 - 96 - 42, 30]);
  for (const row of rows) {
    expect(geometry.y(row.value)).toBe(reference(row.value));
    if (row.value < 0) expect(geometry.y(row.value)).toBeGreaterThan(geometry.y(0));
    if (row.value > 0) expect(geometry.y(row.value)).toBeLessThan(geometry.y(0));
  }
  const bars = geometry.positioned.flatMap((group) => group.bars).filter((bar) => bar.text);
  for (const [index, bar] of bars.entries()) {
    for (const other of bars.slice(index + 1)) {
      const combinedWidth = (valueLabelWidth(bar.text) + valueLabelWidth(other.text)) / 2 + 1;
      expect(Math.abs(bar.labelX - other.labelX) >= combinedWidth || Math.abs(bar.labelY - other.labelY) >= 17).toBe(true);
    }
  }
  expect(rows).toEqual(original);
});
it('orders desktop groups by their maximum and ungrouped bars by value', () => {
  const rows = measureRows([
    model('a-low', 'a', 1), model('a-high', 'a', 100),
    model('b-low', 'b', 2), model('b-high', 'b', 3),
  ], 'cost');
  expect(barGeometry(rows, 'cost', 960, 640, true, false).positioned.map((group) => group.id)).toEqual(['b', 'a']);
  const ungrouped = barGeometry(rows, 'cost', 960, 640, false, false);
  expect(ungrouped.positioned.map((group) => group.id)).toEqual(['a-low', 'b-low', 'b-high', 'a-high']);
});

it('combines endpoints rather than summing and preserves signed, tied and non-monotonic configurations', () => {
  const rows = measureRows([40, 60, 50, 60, -20, -45, 0].map((intelligence, index) => ({
    ...base, id: `endpoint-${index}`, family: 'combined', intelligence, effortOrder: index,
  })), 'intelligence');
  const original = structuredClone(rows);
  const { positioned } = barGeometry(rows, 'intelligence', 960, 640, true, false, true);
  const bars = positioned[0]!.bars;
  expect(new Set(bars.map((bar) => bar.x)).size).toBe(1);
  expect(bars.map((bar) => [bar.baseline, bar.row.value])).toEqual([
    [0, 40], [50, 60], [40, 50], [60, 60], [0, -20], [-20, -45], [0, 0],
  ]);
  expect(bars.map((bar) => bar.row.id)).toEqual(rows.map((row) => row.id));
  expect(bars.filter((bar) => bar.text).map((bar) => bar.row.value)).toEqual([60, -45]);
  expect(rows).toEqual(original);
  const separate = barGeometry(rows, 'intelligence', 960, 640, false, false);
  expect(separate.positioned.every((group) => group.bars[0]!.baseline === 0)).toBe(true);
  expect(separate.positioned).toHaveLength(rows.length);
});

it('fits ten combined columns at the smallest desktop width, including a fifth effort', () => {
  const rows = measureRows(Array.from({ length: 10 }, (_, family) =>
    Array.from({ length: family === 0 ? 5 : 4 }, (_, effortOrder) => ({
      ...base, id: `${family}-${effortOrder}`, family: String(family), effortOrder, intelligence: effortOrder + 1,
    })),
  ).flat(), 'intelligence');
  const width = combinedBarWidth(rows, 537);
  expect(width).toBe(537);
  const { positioned } = barGeometry(rows, 'intelligence', width, 640, true, false, true);
  expect(positioned).toHaveLength(10);
  expect(positioned.flatMap((group) => group.bars)).toHaveLength(rows.length);
  expect(positioned.every((group) => group.barWidth >= 30 && group.barWidth < group.groupWidth)).toBe(true);
});

it('scrolls separate bars only when captions would no longer fit, as with the All preset', () => {
  const selection = (families: number) => measureRows(Array.from({ length: families }, (_, family) => Array.from({ length: 4 }, (_, effortOrder) => ({
    ...base, family: `${family}`, id: `${family}-${effortOrder}`, effortOrder, intelligence: effortOrder + 1,
  }))).flat(), 'intelligence');
  // A nine-model selection stays unscrolled in the narrowest desktop plot, at a 901px viewport.
  expect(separateBarWidth(selection(9), 577, true)).toBe(577);
  const all = selection(34);
  const width = separateBarWidth(all, 1100, true);
  expect(width).toBeGreaterThan(1100);
  expect(barGeometry(all, 'intelligence', width, 640, true, false).positioned.every((group) => group.groupWidth >= 52)).toBe(true);
});

it('keeps a short dense plot upright, with negative values below zero', () => {
  const rows = measureRows(Array.from({ length: 60 }, (_, index) => ({
    ...base, id: `dense-${index}`, family: `dense-${index}`, name: `A very long model name number ${index}`, intelligence: index % 2 ? 50 : -50,
  })), 'intelligence');
  const { y, diagonal } = barGeometry(rows, 'intelligence', 640, 434, true, false);
  expect(diagonal).toBe(true);
  expect(y(-50)).toBeGreaterThan(y(0));
  expect(y(0) - y(50)).toBeGreaterThan(40);
});

it('keeps grouped resource charts as separate bars by default with every value labelled', () => {
  const rows = measureRows([1, 2, 3].map((cost, effortOrder) => ({ ...base, id: `${effortOrder}`, effortOrder, cost })), 'cost');
  const { positioned } = barGeometry(rows, 'cost', 960, 640, true, false);
  const bars = positioned[0]!.bars;
  expect(new Set(bars.map((bar) => bar.x)).size).toBe(rows.length);
  expect(bars.every((bar) => bar.baseline === 0 && bar.text)).toBe(true);
});

it.each(['intelligence', 'cost', 'time'] as const)(
  'combines %s endpoints only when enabled without summing measurements', (metric) => {
    const rows = measureRows([1, 3, 2].map((value, effortOrder) => ({
      ...base, id: `resource-${effortOrder}`, effortOrder, [metric]: value,
    })), metric);
    const separate = barGeometry(rows, metric, 960, 640, true, false).positioned[0]!.bars;
    expect(new Set(separate.map((bar) => bar.x)).size).toBe(3);
    const combined = barGeometry(rows, metric, 960, 640, true, false, true).positioned[0]!.bars;
    expect(new Set(combined.map((bar) => bar.x)).size).toBe(1);
    expect(combined.map((bar) => [bar.baseline, bar.row.value])).toEqual([[0, 1], [2, 3], [1, 2]]);
    expect(combined.find((bar) => bar.row.value === 3)?.text).toBeTruthy();
    expect(combined.filter((bar) => bar.text).map((bar) => bar.row.value)).toEqual([3]);
  },
);
