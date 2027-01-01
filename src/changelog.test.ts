import { expect, it } from 'vitest';
import { formatChange, mergeEfforts, splitBulk } from './changelog-format';
import { archivedChanges, countChanges, splitHistory } from './data/changelog';
import type { FieldChange, ModelChange } from './data/schema';

const updated = (name: string, effortLabel: string, ...fields: FieldChange[]): ModelChange => ({ id: `${name}-${effortLabel}`, name, effortLabel, kind: 'updated', fields });
const added = (name: string, effortLabel: string): ModelChange => ({ id: `${name}-${effortLabel}`, name, effortLabel, kind: 'added', fields: [] });
const speed = { field: 'speed', before: 25, after: 31 } as const;
const score = { field: 'intelligence', before: 63, after: 65 } as const;

it('formats a change with its size and whether it is an improvement', () => {
  expect(formatChange(score)).toMatchObject({ before: '63', after: '65', delta: { text: '+2', tone: 'pos' } });
  expect(formatChange({ field: 'cost', before: 2, after: 3 })).toMatchObject({ before: '$2', after: '$3', delta: { text: '+50%', tone: 'neg' } });
  expect(formatChange({ field: 'cost', before: 8.05, after: 8.0499 }).delta).toMatchObject({ text: '<0.1%', tone: 'flat' });
  expect(formatChange({ field: 'open', before: false, after: true })).toMatchObject({ before: 'No', after: 'Yes', delta: null });
  expect(formatChange({ field: 'cost', before: null, after: 1 })).toMatchObject({ before: 'Not reported', delta: null });
  expect(formatChange({ field: 'costTotal', before: 5782.7312, after: 754.8 })).toMatchObject({ before: '$5,782.73', after: '$754.80' });
  expect(formatChange({ field: 'inputPrice', before: 1.23456, after: 2 })).toMatchObject({ before: '$1.235', after: '$2', suffix: '/ 1M' });
  expect(formatChange({ field: 'time', before: 60, after: 95 })).toMatchObject({ before: '1m 0s', after: '1m 35s', delta: { text: '+35s', tone: 'neg' } });
  // Rounding never hides a change. Both of these are 5m 33s.
  expect(formatChange({ field: 'codingTime', before: 332.52, after: 332.61 })).toMatchObject({ before: '332.52s', after: '332.61s', delta: { text: '+0.1s' } });
});

it('merges efforts with identical changes, in effort order', () => {
  const merge = (changes: ModelChange[]) => mergeEfforts(changes).map(({ efforts }) => efforts);
  expect(merge(['xhigh', 'high', 'Non-reasoning', 'low'].map((effort) => added('Neon', effort)))).toEqual([['non-reasoning', 'low', 'high', 'xhigh']]);
  expect(merge([updated('Neon', 'low', speed), updated('Neon', 'medium', speed), updated('Neon', 'high', score)])).toEqual([['low', 'medium'], ['high']]);
});

it('collapses a field that dozens of models gained together', () => {
  const gained = { field: 'context', before: null, after: 1000 } as const;
  const entries = (count: number) => mergeEfforts([...Array.from({ length: count }, (_, index) => updated(`Model ${index}`, 'high', gained)), updated('Neon', 'high', score)]);
  expect(splitBulk(entries(40))).toMatchObject({ bulk: [{ field: 'context', verb: 'added' }], rest: [{ change: { name: 'Neon' } }] });
  expect(splitBulk(entries(39)).bulk).toEqual([]);
});

it('counts each updated model once and separates timing-only updates', () => {
  expect(countChanges([updated('A', 'low', speed), updated('A', 'high', speed, score), updated('B', 'low', speed)])).toEqual({ added: 0, removed: 0, updated: 2, nonTiming: 1 });
});

it('restores archived updates, rounded only as far as the change stays visible', () => {
  const checkedAt = '2026-10-18T02:23:00.000Z';
  const changes = [
    added('New', 'high'),
    updated('Neon', 'high', { field: 'cost', before: 1.2345678, after: null }, { field: 'speed', before: 100.001, after: 100.002 }, { field: 'costTotal', before: 5782.7312, after: 5741.7911 }),
    updated('Noise', 'high', { field: 'speed', before: 100, after: 100.000000001 }),
  ];
  const { summary, archive } = splitHistory({ source: 'https://example.com', baselineFetchedAt: checkedAt, updates: [{ checkedAt, fetchedAt: checkedAt, previousFetchedAt: checkedAt, changes }] });
  expect(summary.updates).toMatchObject([{ checkedAt, changes: [changes[0]], counts: { added: 1, removed: 0, updated: 1, nonTiming: 1 } }]);
  expect(archivedChanges(archive, checkedAt)).toEqual([
    updated('Neon', 'high', { field: 'cost', before: 1.2346, after: null }, { field: 'speed', before: 100.001, after: 100.002 }, { field: 'costTotal', before: 5782.73, after: 5741.79 }),
  ]);
});
