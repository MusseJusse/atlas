import { renderToStaticMarkup } from 'preact-render-to-string';
import { expect, it, vi } from 'vitest';
import { Chart } from './Charts';
import { models, type Model } from './models';
import { defaults } from './settings';
import { views } from './views';

vi.mock('./hooks', async (original) => ({ ...await original<typeof import('./hooks')>(), useHydrated: () => true }));

const render = (id: (typeof views)[number]['id'], rows: Model[], phone = false, disclosure: string | null = null) => renderToStaticMarkup(
  <Chart view={views.find((view) => view.id === id)!} rows={rows} settings={{ ...defaults, view: id }} phone={phone} highlighted={null} disclosure={disclosure} />,
);

it.each(['cost-intelligence', 'intelligence'] as const)('says when no model has a measurement for %s', (id) => {
  for (const phone of [true, false]) {
    const markup = render(id, [{ ...models[0]!, intelligence: null }], phone);
    expect(markup).toContain('No models to display');
    expect(markup).not.toContain('svg role="group"');
  }
});

it('ranks bars as rows on phones', () => {
  const markup = render('intelligence', [{ ...models[0]!, intelligence: 42 }], true);
  expect(markup).toContain('aria-expanded="false"');
  expect(markup).not.toContain('No models to display');
});

it('states what subscription prices assume inside the SVG', () => {
  const row = { ...models[0]!, cost: 1, intelligence: 42 };
  expect(render('cost-intelligence', [row], false, 'One model uses the full allowance.')).toContain('<desc>One model uses the full allowance.</desc>');
});
