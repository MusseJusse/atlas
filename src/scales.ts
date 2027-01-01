import { formatTick, type Metric } from './formatModel';

type Interval = readonly [number, number];
export type Scale = ReturnType<typeof linearScale>;

/** The 1, 2, 5, or 10 step that splits a span into about `count` parts. */
function tickStep(span: number, count: number) {
  const power = 10 ** Math.floor(Math.log10(span / count));
  const factor = span / count / power;
  return power * (factor >= 7 ? 10 : factor >= 3.2 ? 5 : factor >= 1.4 ? 2 : 1);
}

export function roundTicks([min, max]: Interval, count: number) {
  if (min === max) return [min];
  const step = tickStep(max - min, count);
  const first = Math.ceil(min / step - 1e-9);
  const last = Math.floor(max / step + 1e-9);
  // Twelve digits drop floating point noise such as 0.30000000000000004.
  return Array.from({ length: last - first + 1 }, (_, index) => +((first + index) * step).toPrecision(12));
}

/** Widen a domain to whole ticks. */
export function niceDomain([min, max]: Interval, count = 10): Interval {
  if (min === max) return [min, max];
  const step = tickStep(max - min, count);
  return [Math.floor(min / step) * step, Math.ceil(max / step) * step];
}

export function linearScale(domain: Interval, [start, end]: Interval) {
  const [min, max] = domain;
  const position = (value: number) => (max === min ? 0.5 : (value - min) / (max - min));
  return Object.assign((value: number) => start + (end - start) * position(value), { domain, log: false });
}

/** Chart data and log domains are positive. */
export function logScale(domain: Interval, range: Interval): Scale {
  const linear = linearScale([Math.log(domain[0]), Math.log(domain[1])], range);
  return Object.assign((value: number) => linear(Math.log(value)), { domain, log: true });
}

/** Include every signed measurement and zero, with optional space beyond the bar ends. */
export function barDomain(values: readonly number[], padding = 0): Interval {
  const min = Math.min(0, ...values);
  // An all-zero plot still needs a span; otherwise small values like sub-dollar costs fill the height.
  const max = Math.max(0, ...values) || (min < 0 ? 0 : 1);
  return [min * (1 + padding), max * (1 + padding)];
}

/** Prefer familiar seconds, minutes, and hours over decimal minutes. */
export function durationTicks([min, max]: Interval) {
  const steps = [1, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 21600, 43200, 86400];
  const step = steps.find((candidate) => candidate >= (max - min) / 5) ?? Math.ceil((max - min) / 5 / 86400) * 86400;
  const first = Math.ceil(min / step);
  return Array.from({ length: Math.floor(max / step) - first + 1 }, (_, index) => (first + index) * step);
}

const decades = Array.from({ length: 24 }, (_, index) => 10 ** (index - 9));
const roundSets = [[1, 2, 5], [1, 3], [1]].map((multiples) => decades.flatMap((decade) => multiples.map((multiple) => +(multiple * decade).toPrecision(3))));
const durationSets = [
  [10, 20, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200, 14400],
  [10, 30, 60, 300, 600, 1200, 3600, 14400],
  [10, 60, 600, 3600],
];

/** The densest round ticks whose labels all fit. `spaced` drops the ones that would collide. */
export function axisTicks({ domain, log }: Scale, metric: Metric, count: number, spaced: (ticks: number[]) => number[]) {
  if (!log) return spaced(metric === 'time' ? durationTicks(domain) : roundTicks(domain, count));
  const sets = (metric === 'time' ? durationSets : roundSets).map((set) => set.filter((tick) => tick >= domain[0] && tick <= domain[1]));
  // A narrow range can fall between every round value, so fall back to whatever evenly spaced ticks fit.
  return sets.find((ticks) => ticks.length > 1 && ticks.length <= count && spaced(ticks).length === ticks.length)
    ?? spaced(roundTicks(domain, 5));
}

/** Keep horizontal tick labels readable when precise low prices need more characters. */
export function spacedLabels(ticks: number[], scale: Scale, metric: Metric) {
  let edge = -Infinity;
  const used = new Set<string>();
  return ticks.filter((tick) => {
    const label = formatTick(tick, metric);
    const halfWidth = label.length * 3.5;
    if (used.has(label) || scale(tick) - halfWidth < edge + 10) return false;
    edge = scale(tick) + halfWidth;
    used.add(label);
    return true;
  });
}
