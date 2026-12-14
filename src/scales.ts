type Interval = readonly [number, number];

const e10 = Math.sqrt(50);
const e5 = Math.sqrt(10);
const e2 = Math.sqrt(2);

function tickSpec(start: number, stop: number, count: number): [number, number, number] {
  const step = (stop - start) / Math.max(0, count);
  const power = Math.floor(Math.log10(step));
  const error = step / 10 ** power;
  const factor = error >= e10 ? 10 : error >= e5 ? 5 : error >= e2 ? 2 : 1;
  let i1: number;
  let i2: number;
  let inc: number;
  if (power < 0) {
    inc = 10 ** -power / factor;
    i1 = Math.round(start * inc);
    i2 = Math.round(stop * inc);
    if (i1 / inc < start) ++i1;
    if (i2 / inc > stop) --i2;
    inc = -inc;
  } else {
    inc = 10 ** power * factor;
    i1 = Math.round(start / inc);
    i2 = Math.round(stop / inc);
    if (i1 * inc < start) ++i1;
    if (i2 * inc > stop) --i2;
  }
  if (i2 < i1 && 0.5 <= count && count < 2) return tickSpec(start, stop, count * 2);
  return [i1, i2, inc];
}

function ticks(start: number, stop: number, count: number): number[] {
  if (!(count > 0)) return [];
  if (start === stop) return [start];
  const reverse = stop < start;
  const [i1, i2, inc] = reverse ? tickSpec(stop, start, count) : tickSpec(start, stop, count);
  if (!(i2 >= i1)) return [];
  const n = i2 - i1 + 1;
  const out = new Array<number>(n);
  if (reverse) {
    if (inc < 0) for (let i = 0; i < n; ++i) out[i] = (i2 - i) / -inc;
    else for (let i = 0; i < n; ++i) out[i] = (i2 - i) * inc;
  } else {
    if (inc < 0) for (let i = 0; i < n; ++i) out[i] = (i1 + i) / -inc;
    else for (let i = 0; i < n; ++i) out[i] = (i1 + i) * inc;
  }
  return out;
}

function nice(start: number, stop: number, count: number): [number, number] {
  let prestep: number | undefined;
  while (true) {
    const step = tickSpec(start, stop, count)[2];
    if (step === prestep || step === 0 || !Number.isFinite(step)) return [start, stop];
    if (step > 0) {
      start = Math.floor(start / step) * step;
      stop = Math.ceil(stop / step) * step;
    } else {
      start = Math.ceil(start * step) / step;
      stop = Math.floor(stop * step) / step;
    }
    prestep = step;
  }
}

/** Include every signed measurement and zero, with optional space beyond the bar ends. */
export function barDomain(values: number[], padding = 0): Interval {
  const min = Math.min(0, ...values);
  // An all-zero plot still needs a span; otherwise small values like sub-dollar costs fill the height.
  const max = Math.max(0, ...values) || (min < 0 ? 0 : 1);
  return [min * (1 + padding), max * (1 + padding)];
}

/** Numeric chart coordinates only. Color and string interpolation are not needed here. */
export function linearScale(domain: Interval, range: Interval, options: { nice?: boolean | number } = {}) {
  const count = typeof options.nice === 'number' ? options.nice : 10;
  const [min, max] = options.nice ? nice(domain[0], domain[1], count) : domain;
  const [start, end] = range;
  return Object.assign(
    (value: number) => {
      const position = max === min ? 0.5 : (value - min) / (max - min);
      return start * (1 - position) + end * position;
    },
    { ticks: (count: number) => ticks(min, max, count) },
  );
}

/** Chart data and log domains are positive. Match D3's base-ten tick placement. */
export function logScale([min, max]: Interval, range: Interval) {
  const coordinate = linearScale([Math.log(min), Math.log(max)], range);
  return Object.assign(
    (value: number) => coordinate(Math.log(value)),
    {
      ticks(count: number) {
        const first = Math.log10(min);
        const last = Math.log10(max);
        const powerOfTen = (power: number) => Number(`1e${power}`);
        if (last - first >= count)
          return ticks(first, last, Math.min(last - first, count)).map(powerOfTen);
        const values: number[] = [];
        for (let power = Math.floor(first); power <= Math.ceil(last); power++) {
          for (let multiple = 1; multiple < 10; multiple++) {
            const value = power < 0
              ? multiple / powerOfTen(-power)
              : multiple * powerOfTen(power);
            if (value >= min && value <= max) values.push(value);
          }
        }
        return values.length * 2 < count ? ticks(min, max, count) : values;
      },
    },
  );
}

/** Prefer familiar seconds/minutes/hours instead of decimal-minute intervals. */
export function durationTicks(maximum: number) {
  const steps = [1, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 21600, 43200, 86400];
  const step = steps.find((candidate) => candidate >= maximum / 5) ?? Math.ceil(maximum / 5 / 86400) * 86400;
  return Array.from({ length: Math.floor(maximum / step) + 1 }, (_, index) => index * step);
}
