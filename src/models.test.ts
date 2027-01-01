import { describe, expect, it } from 'vitest';
import { fetchedAt, models, paretoFrontier, selectedModels, type Model } from './models';
import { defaultSelected } from './default-selected';
import { format, formatTick } from './formatModel';
import snapshot from './data/benchmarks.json';
import { filterReasoning } from './data/efforts';
import { modelFields } from './data/schema';

const fixture = (id: string, cost: number | null, intelligence: number | null): Model => ({
  ...models[0]!,
  id,
  family: id,
  cost,
  intelligence,
});

it('packs every configuration with every consumed field, to eight digits', () => {
  expect(fetchedAt).toBe(snapshot.fetchedAt);
  expect(models).toEqual(
    snapshot.models.map((model) => Object.fromEntries(modelFields.map((field) => {
      const value = model[field];
      return [field, typeof value === 'number' ? Number(value.toPrecision(8)) : value];
    }))),
  );
});

it('keeps number precision when reusing formatters across chart metrics', () => {
  expect(format(0.12345, 'cost')).toBe('$0.123');
  expect(format(2, 'cost')).toBe('$2.00');
  expect(format(2, 'cost', true)).toBe('$2');
  expect(format(0.000357, 'cost')).toBe('$0.00036');
  expect(format(52.35, 'intelligence')).toBe('52.4');
  expect(format(52.35, 'tokens', true)).toBe('52');
  expect(format(null, 'cost')).toBe('Not measured');
});

it('prints every axis tick exactly, so half steps keep their own label', () => {
  expect([1000, 1500, 2000, 275_500].map((tick) => formatTick(tick, 'tokens'))).toEqual(['1k', '1.5k', '2k', '275.5k']);
  expect([0, 0.002, 0.0025, 0.1 + 0.2].map((tick) => formatTick(tick, 'cost'))).toEqual(['$0', '$0.002', '$0.0025', '$0.3']);
});

describe('benchmark comparisons', () => {
  it.each([
    ['minimal', 'low', 'medium'],
    ['default', 'medium', 'low'],
  ])('filters %s with %s while preserving source configurations', (effort, group, otherGroup) => {
    const source = models.filter((model) => model.effort === effort || model.effort === group);
    const selected = [...new Set(source.map((model) => model.family))];
    expect(source.some((model) => model.effort === effort)).toBe(true);
    expect(source.some((model) => model.effort === group)).toBe(true);
    expect(filterReasoning(selectedModels(selected), []).filter((model) => source.includes(model))).toEqual(source);
    expect(filterReasoning(selectedModels(selected), [otherGroup]).filter((model) => source.includes(model))).toEqual(source);
    expect(filterReasoning(selectedModels(selected), [group]).some((model) => source.includes(model))).toBe(false);
  });
  it('removes dominated points and lower-scoring ties without treating missing values as zero', () => {
    const rows = [
      fixture('missing-cost', null, 100),
      fixture('missing-score', 0.01, null),
      fixture('cheap', 1, 20),
      fixture('tie', 1, 25),
      fixture('dominated', 2, 24),
      fixture('best', 3, 30),
      fixture('same-score', 4, 30),
    ];
    expect(paretoFrontier(rows, 'cost').map((row) => row.id)).toEqual(['tie', 'best']);
  });
  it('excludes reasoning variants without removing other variants in the same family', () => {
    const rows = filterReasoning(selectedModels(defaultSelected), ['none', 'high']);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some((row) => row.effort === 'high' || row.effort === 'none')).toBe(false);
    expect(rows.some((row) => row.effort === 'max')).toBe(true);
    expect(rows.every((row) => defaultSelected.includes(row.family))).toBe(true);
  });
  it('keeps max visible only when it is the sole reasoning tier, and files Persistent under Max', () => {
    const row = (family: string, effort: string) => ({ family, effort });
    const rows = [
      row('solo', 'max'), row('solo', 'none'),
      row('tiered', 'high'), row('tiered', 'max'), row('tiered', 'persistent'),
    ];
    expect(filterReasoning(rows, ['none', 'max'])).toEqual([rows[0], rows[2]]);
    expect(filterReasoning(rows, ['max'])).toEqual([rows[0], rows[1], rows[2]]);
  });
});

it('rounds before choosing a compact unit', () => {
  expect([59.4, 59.7, 90, 3599, 5400].map((value) => format(value, 'time', true))).toEqual(['59s', '1m', '1.5m', '1h', '1.5h']);
  expect([999.6, 1200, 999_600, 1.2e9].map((value) => format(value, 'tokens', true))).toEqual(['1k', '1k', '1M', '1B']);
});
