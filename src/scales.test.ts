import { expect, test } from 'vitest';
import { axisTicks, barDomain, durationTicks, linearScale, logScale, niceDomain, roundTicks } from './scales';

test('ticks fall on round values inside the domain', () => {
  expect(roundTicks([0, 65], 4)).toEqual([0, 20, 40, 60]);
  expect(roundTicks([0.1, 0.45], 4)).toEqual([0.1, 0.2, 0.3, 0.4]);
  expect(roundTicks([-88.6, 46.4], 4)).toEqual([-50, 0]);
  expect(roundTicks([1, 1], 4)).toEqual([1]);
  expect(niceDomain([-3, 97])).toEqual([-10, 100]);
});

test('log axes use the densest round ticks that fit, and still label a range between them', () => {
  const ticks = (min: number, max: number, count: number) => axisTicks(logScale([min, max], [0, 600]), 'cost', count, (ticks) => ticks);
  expect(ticks(0.05, 12, 12)).toEqual([0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10]);
  expect(ticks(0.05, 12, 5)).toEqual([0.1, 0.3, 1, 3, 10]);
  expect(ticks(0.75, 0.85, 12).length).toBeGreaterThan(1);
});

test('duration ticks stay inside a range that starts above zero', () => {
  expect(durationTicks([400, 1400])).toEqual([600, 900, 1200]);
  expect(durationTicks([0, 1400])).toEqual([0, 300, 600, 900, 1200]);
});

test('log positions are proportional to ratios', () => {
  const scale = logScale([1, 100], [0, 10]);
  expect([1, 10, 100].map((value) => Math.round(scale(value) * 1e9) / 1e9)).toEqual([0, 5, 10]);
});

test('signed chart scales include zero and keep negative scores within desktop and mobile bounds', () => {
  // An all-zero plot spans up from the baseline instead of centring its bars.
  expect(barDomain([0])).toEqual([0, 1]);
  const cases = [[-88.6, 0, 46.4], [-21.9, -5.5], [0], [], [0, 52.4]].flatMap((values) => [{ values, padding: 0 }, { values, padding: 0.15 }]);
  for (const { values, padding } of cases) {
    const domain = barDomain(values, padding);
    const desktop = linearScale(domain, [300, 30]);
    const mobile = linearScale(domain, [0, 100]);
    for (const value of [...values, 0]) {
      expect(desktop(value)).toBeGreaterThanOrEqual(30);
      expect(desktop(value)).toBeLessThanOrEqual(300);
      expect(mobile(value)).toBeGreaterThanOrEqual(0);
      expect(mobile(value)).toBeLessThanOrEqual(100);
      if (value < 0) expect(desktop(value)).toBeGreaterThan(desktop(0));
      if (value > 0) expect(desktop(value)).toBeLessThan(desktop(0));
    }
  }
});
