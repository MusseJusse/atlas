import { expect, it } from 'vitest';
import { chartRows } from './chart-rows';
import { models, type Model } from './models';

const max: Model = { ...models[0]!, id: 'max', family: 'test', effort: 'max', intelligence: 32, cost: 0.6 };
const high: Model = { ...max, id: 'high', effort: 'high', intelligence: 28 };
const none: Model = { ...max, id: 'none', effort: 'none' };
const scatter = { mode: 'scatter', metric: 'cost' } as const;
const ids = (rows: Model[], view: Parameters<typeof chartRows>[1] = scatter, { linear = false, excluded = ['none', 'low', 'max'] } = {}) =>
  chartRows(rows, view, { linear, excluded }).map((row) => row.id);

it('keeps Max when the other levels lack a measurement on either axis', () => {
  expect(ids([max, { ...high, cost: null }, none])).toEqual(['max']);
  expect(ids([max, { ...high, intelligence: null }, none])).toEqual(['max']);
  // The ranking doesn't need the cost, so the other level counts there.
  expect(ids([max, { ...high, cost: null }, none], { mode: 'bars', metric: 'intelligence' })).toEqual(['high']);
});

it('hides Max when another level is measured, even if that one is excluded too', () => {
  expect(ids([max, high, none])).toEqual(['high']);
  expect(ids([max, high], scatter, { excluded: ['max', 'high'] })).toEqual([]);
});

it('counts a free level only on a linear scale', () => {
  const free = { ...high, cost: 0 };
  expect(ids([max, free])).toEqual(['max']);
  expect(ids([max, free], scatter, { linear: true })).toEqual(['high']);
});
