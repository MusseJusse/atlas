import { expect, it } from 'vitest';
import { models } from '../models';
import type { ScatterRow } from './scatter-geometry';
import {
  classifyTouchMove,
  nearbyCluster,
  shortEffortLabel,
  snapTouchPoint,
  stepEffort,
  type ScatterPoint,
} from './touch-scrub';

const base: ScatterRow = { ...models[0]!, value: 1, score: 50 };

function point(
  id: string,
  family: string,
  x: number,
  y: number,
  score = 50,
  effortOrder = 20,
): ScatterPoint {
  return {
    x,
    y,
    row: { ...base, id, family, score, intelligence: score, effortOrder },
  };
}

it('distinguishes vertical scrolling from horizontal or diagonal chart scrubbing', () => {
  expect(classifyTouchMove(3, 4)).toBe('pending');
  expect(classifyTouchMove(0, 12)).toBe('scrolling');
  expect(classifyTouchMove(5, -14)).toBe('scrolling');
  expect(classifyTouchMove(12, 0)).toBe('scrubbing');
  expect(classifyTouchMove(-10, 9)).toBe('scrubbing');
  expect(classifyTouchMove(10, 10)).toBe('scrubbing');
});

it('snaps to the nearest point with hysteresis that prevents midpoint chatter', () => {
  const a = point('a', 'fam-a', 100, 100, 50);
  const b = point('b', 'fam-b', 140, 100, 55);
  const pts = [a, b];

  // Initial snap picks nearest point.
  expect(snapTouchPoint(pts, 105, 100, null, Infinity)).toBe(a);
  expect(snapTouchPoint(pts, 135, 100, null, Infinity)).toBe(b);

  // Just past midpoint (x=121), hysteresis holds on current point `a`.
  expect(snapTouchPoint(pts, 121, 100, a.row.id, Infinity)).toBe(a);
  // Moving decisively past hysteresis (x=123) switches cleanly to `b`.
  expect(snapTouchPoint(pts, 123, 100, a.row.id, Infinity)).toBe(b);
  // Small jitter back (x=121) holds on `b`.
  expect(snapTouchPoint(pts, 121, 100, b.row.id, Infinity)).toBe(b);

  // Respects tap radius limit when finite.
  expect(snapTouchPoint(pts, 100, 145, null, 38)).toBeNull();
  expect(snapTouchPoint(pts, 100, 130, null, 38)).toBe(a);
});

it('handles exact overlapping points deterministically and preserves current selection', () => {
  const lower = point('lower', 'fam-a', 100, 100, 52);
  const higher = point('higher', 'fam-b', 100, 100, 58);

  // Without a current selection, higher score wins deterministically regardless of array order.
  expect(snapTouchPoint([lower, higher], 100, 100, null, 38)).toBe(higher);
  expect(snapTouchPoint([higher, lower], 100, 100, null, 38)).toBe(higher);

  // While scrubbing, staying over an exact overlap preserves the current selection without flickering.
  expect(snapTouchPoint([lower, higher], 100, 100, lower.row.id, Infinity)).toBe(lower);
});

it('builds a deterministic overlap cluster deduplicated to one dot per neighboring family', () => {
  const anchor = point('a-high', 'fam-a', 200, 100, 58, 40);
  const sameFamilyNear = point('a-low', 'fam-a', 203, 101, 56, 20);
  const otherNearClose = point('b-high', 'fam-b', 205, 102, 60, 40);
  const otherNearFar = point('b-low', 'fam-b', 211, 105, 54, 20);
  const thirdNear = point('c-max', 'fam-c', 194, 104, 55, 60);
  const farAway = point('d-high', 'fam-d', 250, 100, 62, 40);

  const cluster = nearbyCluster(
    [anchor, sameFamilyNear, otherNearClose, otherNearFar, thirdNear, farAway],
    anchor,
    14,
  );

  // Same-family sibling is excluded (handled by reasoning stepper); only closest dot of fam-b is kept;
  // farAway is outside radius; ordered by score descending.
  expect(cluster.map((entry) => entry.row.id)).toEqual(['b-high', 'a-high', 'c-max']);
});

it('formats compact reasoning labels and steps cleanly across a model family', () => {
  expect(shortEffortLabel('none', 'Non-reasoning')).toBe('None');
  expect(shortEffortLabel('minimal', 'minimal')).toBe('Min');
  expect(shortEffortLabel('low', 'low')).toBe('Low');
  expect(shortEffortLabel('medium', 'medium')).toBe('Med');
  expect(shortEffortLabel('high', 'high')).toBe('High');
  expect(shortEffortLabel('xhigh', 'xhigh')).toBe('xHigh');
  expect(shortEffortLabel('max', 'max')).toBe('Max');
  expect(shortEffortLabel('persistent', 'persistent')).toBe('Max+');

  const rows = [{ id: 'low' }, { id: 'med' }, { id: 'high' }];
  expect(stepEffort(rows, 'low', -1)).toBeNull();
  expect(stepEffort(rows, 'low', 1)).toEqual({ id: 'med' });
  expect(stepEffort(rows, 'med', 1)).toEqual({ id: 'high' });
  expect(stepEffort(rows, 'high', 1)).toBeNull();
  expect(stepEffort(rows, 'high', -1)).toEqual({ id: 'med' });
});
