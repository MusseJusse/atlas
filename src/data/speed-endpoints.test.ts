import { expect, it, vi } from 'vitest';
import { barGroups, fetchedAt, models, visibleModels } from '../models';
import { formatModelValue } from '../formatModel';
import { readSettings, readView, writeSettings } from '../state';
import { speedEndpoints } from './speed-endpoints';

// The current index no longer measures GPT-6.1 Sol High. Supply a known workload for the estimate.
vi.mock(import('virtual:benchmarks'), async (importOriginal) => {
  const { default: snapshot } = await importOriginal();
  const models = snapshot.models.map((row) =>
    row.id === 'gpt-6-1-sol-high' ? { ...row, tokens: 13200, time: 300 } : row);
  return { default: { ...snapshot, models } };
});

it('estimates Ultrafast task time from High tokens and labels only that estimate', () => {
  const [endpoint] = speedEndpoints;
  const baseline = models.find((model) => model.id === endpoint.timeEstimate?.baselineModelId);
  expect(baseline?.family).toBe(endpoint.parentFamily);
  expect(baseline?.effort).toBe('high');
  expect(endpoint.timeEstimate?.baselineTokens).toBe(baseline?.tokens);
  expect(endpoint.time).toBeCloseTo(baseline!.tokens! / endpoint.speed!, 8);
  expect(endpoint.timeEstimate?.baselineFetchedAt).toBe(fetchedAt);
  expect(formatModelValue(endpoint, 'time')).toBe('~39s');
  expect(formatModelValue(endpoint, 'time', true)).toBe('~39s');
  expect(formatModelValue(endpoint, 'speed')).toBe('336.4');
  expect(formatModelValue({ ...endpoint, time: null }, 'time')).toBe('Not measured');
  expect(formatModelValue({ ...endpoint, timeEstimate: undefined }, 'time')).toBe('39s');
});

it('includes task times and the Ultrafast estimate while omitting missing measurements', () => {
  const [endpoint] = speedEndpoints;
  const selected = [endpoint.parentFamily];
  const url = writeSettings({ ...readSettings(''), selected }, 'time-task');
  expect(readView(url)).toBe('time-task');
  const rows = [
    ...visibleModels(readSettings(url).selected, ['none', 'max']),
    { ...endpoint, family: 'missing-time', time: null },
  ];
  const groups = barGroups(rows, 'time', true, false);
  expect(groups.map((group) => group.id)).toEqual([endpoint.family, endpoint.parentFamily]);
  expect(groups[0]?.rows).toEqual([endpoint]);
  expect(groups[1]?.rows.every((row) => row.time !== null && row.effort !== 'max')).toBe(true);
});
