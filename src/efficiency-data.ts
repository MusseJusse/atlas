import type { Model } from './data/schema.ts';

type EfficiencyModel = Pick<Model, 'id' | 'released' | 'intelligence' | 'cost'>;

/**
 * The records for the cheapest model at each score, in release order. Prices are today's, not historical ones,
 * as in Artificial Analysis's own efficiency charts. A log axis has no place for a free model.
 */
export function efficiencySeries<Row extends EfficiencyModel>(rows: readonly Row[]) {
  const candidates = rows
    .flatMap((model) => {
      const { released: date, intelligence: score, cost: value } = model;
      return date !== null && score !== null && value !== null && value > 0 ? [{ date, score, value, model }] : [];
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.value - b.value || a.model.id.localeCompare(b.model.id));
  return [10, 20, 30, 40, 50, 60].map((threshold) => {
    let best = Infinity;
    const points = candidates.filter(({ score, value }) => {
      const record = score >= threshold && value < best;
      if (record) best = value;
      return record;
    });
    return { threshold, points };
  });
}

const unit = (unit: 'day' | 'month') => new Intl.NumberFormat('en', { style: 'unit', unit, unitDisplay: 'long', maximumFractionDigits: 1 });
const formats = { day: unit('day'), month: unit('month') };

/** Time between two dates, in days below one average month. */
export function elapsed(from: string, to: string) {
  const days = (Date.parse(to) - Date.parse(from)) / 864e5;
  const months = days / (365.2425 / 12);
  return months < 1 ? formats.day.format(days) : formats.month.format(months);
}
