import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { Chart } from './Charts';
import { models, views, type Model } from './models';
import { defaults } from './state';
import { useHydrated } from './useHydrated';

vi.mock('./useHydrated', () => ({ useHydrated: vi.fn(() => true) }));

afterEach(() => vi.mocked(useHydrated).mockReturnValue(true));

const rangeView = views.find((view) => view.id === 'intelligence')!;

function renderChart(rows: Model[], phone: boolean, view = rangeView) {
  return renderToStaticMarkup(
    <Chart
      phone={phone}
      view={view}
      rows={rows}
      settings={defaults}
      highlighted={null}
      onHighlight={() => {}}
    />,
  );
}

it.each([true, false])('shows the existing empty state for range charts, phone=%s', (phone) => {
  for (const rows of [[], [{ ...models[0]!, intelligence: null }]]) {
    const markup = renderChart(rows, phone);
    expect(markup).toContain('No models to display');
    expect(markup).toContain('Select a model with measurements for this view.');
    expect(markup).not.toContain('svg role="group"');
    expect(markup).not.toContain('tabular-nums');
  }
});

it('keeps populated phone ranges without mounting the desktop chart', async () => {
  const { loadRanking } = await import('./charts/lazy-views');
  await loadRanking();
  const markup = renderChart([{ ...models[0]!, intelligence: 42 }], true);
  expect(markup).toContain('aria-expanded="false"');
  expect(markup).not.toContain('svg role="group"');
  expect(markup).not.toContain('No models to display');
});

it('keeps empty charts behind the hydration guard', () => {
  vi.mocked(useHydrated).mockReturnValue(false);
  expect(renderChart([], true)).not.toContain('No models to display');
  expect(renderChart([], false)).not.toContain('No models to display');
});

it('keeps subscription provenance inside the SVG', async () => {
  const { pricingDisclosure } = await import('./data/subscriptions');
  const row: Model = { ...models[0]!, cost: 1, intelligence: 42, taskPricing: {
    basis: 'subscription', apiCost: 2, plan: 'ChatGPT Pro 10x', feeUsd: 100, confidence: 'high',
    dataDate: '2026-11-01', ratio: 0.5, resetBoost: 1,
  } };
  const markup = renderToStaticMarkup(<Chart phone={false} view={views[0]} rows={[row]}
    settings={{ ...defaults, pricingMode: 'subscription', frontier: true }}
    pricingContext={pricingDisclosure([row], false)} highlighted={null} onHighlight={() => {}} />);
  expect(markup).toContain('<metadata>');
  expect(markup).toContain('One model uses the full allowance');
  expect(markup).toContain('External coding token mix');
  expect(markup).toContain('ChatGPT Pro 10x');
});
