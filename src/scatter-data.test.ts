import { expect, it } from 'vitest';
import { models, paretoFrontier, type Model } from './models';
import { linearScale, logScale } from './scales';
import { scatterDomain, scatterRows } from './scatter-data';

const fixture = (id: string, cost: number | null, intelligence: number | null): Model => ({
  ...models[0]!,
  id,
  family: id,
  cost,
  intelligence,
});

it('keeps measured zero cost and intelligence on linear scatter and its frontier', () => {
  const free = fixture('free', 0, 20);
  const rows = [
    free,
    fixture('dominated', 1, 10),
    fixture('smarter', 2, 30),
    fixture('zero-score', 3, 0),
    fixture('missing-cost', null, 40),
    fixture('missing-score', 0, null),
  ];
  const points = scatterRows(rows, 'cost', true);
  expect(points.map((row) => row.id)).toEqual(['free', 'dominated', 'smarter', 'zero-score']);
  expect(paretoFrontier(points, 'cost').map((row) => row.id)).toEqual(['free', 'smarter']);
  expect(linearScale(scatterDomain(points, 'cost', true), [64, 900], { nice: true })(free.cost!)).toBe(64);
});

it('excludes zero and missing log measurements while preserving positive coordinates', () => {
  const rows = [
    fixture('free', 0, 20),
    fixture('paid', 2, 30),
    fixture('missing-cost', null, 40),
    fixture('missing-score', 1, null),
  ];
  const points = scatterRows(rows, 'cost', false);
  expect(points.map((row) => row.id)).toEqual(['paid']);
  const domain = scatterDomain(points, 'cost', false);
  expect(domain).toEqual([1.4, 2.16]);
  const x = logScale(domain, [46, 356]);
  expect(x(points[0]!.cost!)).toBeGreaterThan(46);
  expect(x(points[0]!.cost!)).toBeLessThan(356);
});
