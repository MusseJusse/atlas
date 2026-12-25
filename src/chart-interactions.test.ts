import { expect, it } from 'vitest';
import { models, type Model } from './models';
import { resolveChartInteraction } from './chart-interactions';
import { scatterRows } from './scatter-data';

it('shares preview and pin precedence with keyed efficiency records', () => {
  const hover = { id: '10:shared', threshold: 10 };
  const pin = { id: '20:shared', threshold: 20 };
  const rows = [hover, pin];
  expect(resolveChartInteraction(rows, null, null).activeModel).toBeNull();
  expect(resolveChartInteraction(rows, null, hover.id).activeModel).toBe(hover);
  expect(resolveChartInteraction(rows, pin.id, hover.id).activeModel).toBe(pin);
  expect(resolveChartInteraction(rows, pin.id, null).activeModel).toBe(pin);
  expect(resolveChartInteraction([hover], pin.id, hover.id).activeModel).toBe(hover);
});

it('lets a visible hover replace a filtered pin and restores the pin when re-enabled', () => {
  const pin: Model = { ...models[0]!, id: 'pin', cost: 2, intelligence: 30 };
  const hover: Model = { ...pin, id: 'hover' };
  const rows = [pin, hover];
  expect(resolveChartInteraction(rows, pin.id, hover.id).activeModel).toBe(pin);
  expect(resolveChartInteraction([hover], pin.id, hover.id)).toEqual({ pinned: null, activeModel: hover });
  expect(resolveChartInteraction([hover], pin.id, null).activeModel).toBeNull();
  expect(resolveChartInteraction([hover], null, pin.id).activeModel).toBeNull();
  expect(resolveChartInteraction(rows, pin.id, hover.id).pinned).toBe(pin);
});

it('uses scale-eligible rows so a zero-cost pin cannot block a log preview', () => {
  const free: Model = { ...models[0]!, id: 'free', cost: 0, intelligence: 20 };
  const paid: Model = { ...free, id: 'paid', cost: 1 };
  const rows = [free, paid];
  expect(resolveChartInteraction(scatterRows(rows, 'cost', true), free.id, paid.id).activeModel).toBe(free);
  expect(resolveChartInteraction(scatterRows(rows, 'cost', false), free.id, paid.id)).toEqual({
    pinned: null,
    activeModel: paid,
  });
});

it('uses current measurements and drops interactions with no plottable configuration', () => {
  const current: Model = { ...models[0]!, cost: 2, intelligence: 30 };
  const refreshed = { ...current, cost: 3 };
  expect(resolveChartInteraction([refreshed], current.id, null).activeModel).toBe(refreshed);
  expect(resolveChartInteraction([], current.id, current.id)).toEqual({
    pinned: null,
    activeModel: null,
  });
});
