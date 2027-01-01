import { expect, it } from 'vitest';
import { models, type Model } from '../models';
import { barGeometry, barGroups } from './bar-geometry';
import { cardPosition, measureRows, measureScatterRows, scatterGeometry } from './scatter-geometry';

const base: Model = { ...models[0]!, name: 'Model' };
const model = (id: string, family: string, cost: number | null, intelligence = 40): Model => ({ ...base, id, family, cost, intelligence });
/** One family per count, with that many reasoning levels. */
const rowsOf = (...levels: number[]) => measureRows(levels.flatMap((count, family) => Array.from({ length: count }, (_, effortOrder) => ({
  ...base, id: `${family}-${effortOrder}`, family: `${family}`, effortOrder, intelligence: effortOrder + 1,
}))), 'intelligence');
const plot = { metric: 'intelligence', width: 960, height: 640, bars: 'grouped', sort: 'asc' } as const;
const scatter = { metric: 'cost', height: 540, table: true, linear: false } as const;

it('plots free models only on a linear axis, and unmeasured ones never', () => {
  const source = [model('free', 'free', 0, 35), model('small', 'a', 0.2), model('null', 'c', null), { ...model('no-score', 'c', 1), intelligence: null }];
  expect(measureScatterRows(source, 'cost', true).map((row) => row.id)).toEqual(['free', 'small']);
  expect(measureScatterRows(source, 'cost', false).map((row) => row.id)).toEqual(['small']);
});

it('lists the highest visible reasoning level even when a lower one scores better', () => {
  const rows = measureScatterRows([
    { ...model('high', 'a', 2, 53), effortOrder: 40 },
    { ...model('low', 'a', 1, 54), effortOrder: 20 },
    { ...model('max', 'a', null, 55), effortOrder: 60 },
    model('other', 'b', 1.5, 53.5),
  ], 'cost', false);
  for (const width of [375, 1100]) {
    const geometry = scatterGeometry(rows, { ...scatter, width });
    expect(geometry.labels.map((row) => row.id)).toEqual(['other', 'high']);
    expect([...geometry.frontierIds]).toEqual(['low']);
    // Connectors need the table beside the plot.
    expect(geometry.connectors).toBe(width === 1100);
  }
});

it.each([375, 1100])('labels a log axis too narrow for any round tick, width=%s', (width) => {
  const rows = measureScatterRows([model('low', 'a', 0.75), model('high', 'a', 0.85)], 'cost', false);
  expect(scatterGeometry(rows, { ...scatter, width }).xTicks.length).toBeGreaterThan(1);
});

it('never puts the details card over the active point', () => {
  // A cloud across the whole plot, so every corner covers something.
  const cloud = rowsOf(...Array.from({ length: 60 }, (_, index) => index + 1)).map((row, index) => ({ ...row, intelligence: 10 + ((index * 17) % 50) }));
  const geometry = scatterGeometry(measureScatterRows(cloud, 'cost', true), { ...scatter, width: 640, height: 420, linear: true });
  for (const card of [{ width: 200, height: 230 }, { width: 420, height: 380 }])
    for (const { row, x, y } of geometry.points) {
      const { left, top } = cardPosition(geometry, row.id, card);
      expect(x > left && x < left + card.width && y > top && y < top + card.height).toBe(false);
    }
});

it('sorts groups by either end and rows by effort', () => {
  const rows = measureRows([
    { ...model('wide-high', 'wide', 10), effortOrder: 30 }, model('narrow', 'narrow', 2), { ...model('wide-low', 'wide', 1), effortOrder: 10 },
  ], 'cost');
  const ids = (...args: [boolean, 'asc' | 'desc', 'minimum' | 'maximum']) => barGroups(rows, ...args).map((group) => group.id);
  expect(ids(true, 'asc', 'minimum')).toEqual(['wide', 'narrow']);
  expect(ids(true, 'asc', 'maximum')).toEqual(['narrow', 'wide']);
  expect(ids(false, 'desc', 'maximum')).toEqual(['wide-high', 'narrow', 'wide-low']);
  expect(barGroups(rows, true, 'asc', 'minimum')[0]?.rows.map((row) => row.id)).toEqual(['wide-low', 'wide-high']);
});

it('stacks endpoints rather than sums, on both sides of zero', () => {
  const rows = measureRows([40, 60, 50, 60, -20, -45, 0].map((intelligence, index) => ({ ...base, id: `${index}`, intelligence, effortOrder: index })), 'intelligence');
  const { groups: [group], labels } = barGeometry(rows, { ...plot, bars: 'combined' });
  const { bars } = group!;
  expect(new Set(bars.map((bar) => bar.x)).size).toBe(1);
  expect(bars.map((bar) => [bar.from, bar.row.value])).toEqual([[0, 40], [50, 60], [40, 50], [60, 60], [0, -20], [-20, -45], [0, 0]]);
  expect([...labels.keys()]).toEqual(['3']);
});

it('writes values beside their bars without covering a bar or another value', () => {
  const rows = rowsOf(6, 5, 4, 6, 5, 3).map((row, index) => ({ ...row, value: 20 + ((index * 7) % 31) }));
  const { groups, labels, y } = barGeometry(rows, { ...plot, metric: 'cost' });
  const bars = groups.flatMap((group) => group.bars);
  const placed = [...labels.values()];
  // Bars here are narrower than "$20.00", so only those with a shorter neighbour or free space above get their value.
  expect(placed.length).toBeGreaterThan(groups.length);
  for (const label of placed) {
    expect(placed.filter((other) => other !== label && Math.abs(other.x - label.x) < (other.width + label.width) / 2 && Math.abs(other.y - label.y) < 11)).toEqual([]);
    expect(bars.filter((bar) => bar.x < label.x + label.width / 2 && bar.x + bar.width > label.x - label.width / 2 && y(bar.row.value) < label.y)).toEqual([]);
  }
});

it('scrolls only when bars would get too thin', () => {
  // Nine models fit the narrowest desktop plot.
  expect(barGeometry(rowsOf(...Array<number>(9).fill(4)), { ...plot, width: 577 }).width).toBe(577);
  expect(barGeometry(rowsOf(...Array<number>(34).fill(4)), { ...plot, width: 1100 }).width).toBeGreaterThan(1100);
  const combined = barGeometry(rowsOf(5, ...Array<number>(10).fill(4)), { ...plot, width: 537, bars: 'combined' });
  expect(combined.width).toBe(537);
  expect(combined.groups.every((group) => group.barWidth >= 30)).toBe(true);
});

it('keeps room for the bars in a short, dense plot with slanted names', () => {
  const rows = measureRows(Array.from({ length: 60 }, (_, index) => ({
    ...base, id: `${index}`, family: `${index}`, name: `A very long model name number ${index}`, intelligence: index % 2 ? 50 : -50,
  })), 'intelligence');
  const { y, diagonal } = barGeometry(rows, { ...plot, width: 640, height: 434 });
  expect(diagonal).toBe(true);
  expect(y(-50)).toBeGreaterThan(y(0));
  expect(y(0) - y(50)).toBeGreaterThan(40);
});
