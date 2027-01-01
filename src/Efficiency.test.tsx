import { renderToStaticMarkup } from 'preact-render-to-string';
import { expect, it, vi } from 'vitest';
import { Efficiency } from './Efficiency';

vi.mock('virtual:benchmarks', async () => {
  const { default: baseline } = await import('./data/benchmarks.json');
  const record = (id: string, released: string, intelligence: number, cost: number) =>
    ({ ...baseline.models[0], id, name: id, effortLabel: 'High', released, intelligence, cost });
  return { default: { fetchedAt: '2026-10-26T12:00:00.000Z', models: [
    record('First', '2026-07-01', 45, 8), record('Close', '2026-08-01', 43, 0.55), record('Cheaper', '2026-09-01', 42, 0.5),
  ] } };
});

it('leads with the biggest price drop and lists only the scores a model has reached', () => {
  const markup = renderToStaticMarkup(<Efficiency />);
  expect(markup.replace(/<[^>]+>/g, '')).toContain('16× cheaper than');
  expect(markup).toContain('Score ≥ 40: $8.00 to $0.50, 16× cheaper in 2 months');
  expect(markup).not.toContain('Score ≥ 50');
  expect(markup).not.toContain('aria-expanded="true"');
});
