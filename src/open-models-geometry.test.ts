import { expect, it } from 'vitest';
import { bobBench } from './data/bob-bench';
import { bbcGeometry, bbwGeometry, placeLabels, spreadLabels, tierFrontiers } from './open-models-geometry';

const { bbw, bbc } = bobBench;

it('draws a separate frontier inside each VRAM tier', () => {
  const ids = (tier: '24gb' | '16gb' | 'cloud') => tierFrontiers(bbw.arms).get(tier)!.map((arm) => arm.id);
  expect(ids('24gb')).toEqual(['inkling-2-mini-minimal', 'qwen-4-high', 'glimmer-1-5-xhigh']);
  expect(ids('16gb')).toEqual(['ift-1-5-qwen-3-8-iq3-s', 'qwen-3-6-27b-ud-iq3-xxs']);
  expect(ids('cloud')).toEqual(['mistral-5-nano-high']);
});

it('zooms to the focused tier, keeps cloud arms beside 24 GB, and labels every arm in view', () => {
  const g = bbwGeometry(bbw.arms, '24gb', 900, 400);
  const active = g.points.filter((point) => point.active);
  expect(active.map((point) => point.arm.tier).sort()).toEqual(['24gb', '24gb', '24gb', '24gb', 'cloud']);
  expect(active.every((point) => point.label)).toBe(true);
  // The 16 GB arms score far below this view.
  expect(g.points.some((point) => point.arm.tier === '16gb')).toBe(false);
  expect(g.yTicks[1]!.value - g.yTicks[0]!.value).toBeLessThan(0.01);
  expect(g.yTicks[0]!.label).toMatch(/^0\.\d{3}$/);
});

it('moves a label off a neighbour instead of overlapping it, and drops it when nothing fits', () => {
  const plot = { left: 0, right: 300, top: 0, bottom: 200 };
  const [first, second] = placeLabels([
    { x: 100, y: 100, text: 'First arm', labelled: true },
    { x: 104, y: 100, text: 'Second arm', labelled: true },
  ], plot);
  // The neighbour's dot blocks the first label's right side, so the two labels split left and right.
  expect(first).toEqual({ x: 91, y: 104, anchor: 'end' });
  expect(second).toEqual({ x: 113, y: 104, anchor: 'start' });
  expect(placeLabels([{ x: 10, y: 10, text: 'A label far wider than this tiny plot', labelled: true }], { left: 0, right: 40, top: 0, bottom: 40 })).toEqual([null]);
});

it('spreads end labels apart without leaving the plot', () => {
  expect(spreadLabels([50, 52, 51], 17, 10, 200)).toEqual([50, 84, 67]);
  expect(spreadLabels([195, 196], 17, 10, 200)).toEqual([183, 200]);
});

it('averages BBC runs per arm and swaps end labels for a legend on narrow screens', () => {
  const wide = bbcGeometry(bbc.arms, bbc.tasks, bbc.budgetMinutes, 900, 380);
  const glimmer10 = wide.arms.find((arm) => arm.arm.id === 'glimmer-1-0')!;
  expect(glimmer10.solved).toBeCloseTo(259 / 9);
  expect(glimmer10.stoppedAt).toBeLessThan(8);
  expect(wide.endLabels).toBe(true);
  expect(wide.yTicks.at(-1)!.label).toBe('82');
  expect(bbcGeometry(bbc.arms, bbc.tasks, bbc.budgetMinutes, 360, 300).endLabels).toBe(false);
});
