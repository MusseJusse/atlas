import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Changelog } from './Changelog';
import { countChanges, type ChangeHistory, type ModelChange } from './data/changelog';

const history: ChangeHistory = {
  source: 'https://artificialanalysis.ai/models',
  baselineFetchedAt: '2026-10-13T20:47:14.735Z',
  updates: [
    {
      checkedAt: '2026-10-18T02:23:00.000Z',
      previousFetchedAt: '2026-10-13T20:47:14.735Z',
      fetchedAt: '2026-10-17T12:00:00.000Z',
      changes: [
        {
          id: 'example',
          name: 'Example <model>',
          effortLabel: 'Max',
          kind: 'added',
          fields: [
            { field: 'speed', before: null, after: 0 },
            { field: 'deprecated', before: false, after: true },
            { field: 'cost', before: 0.0000000000001, after: 0.0000000000002 },
          ],
        },
        { id: 'updated', name: 'Updated model', effortLabel: 'Max', kind: 'updated', fields: [] },
        { id: 'removed', name: 'Removed model', effortLabel: 'Max', kind: 'removed', fields: [] },
      ],
    },
  ],
};

it('defaults to added changes and preserves exact field values', () => {
  const markup = renderToStaticMarkup(<Changelog history={history} />);
  expect(markup).toMatch(/<button[^>]*aria-pressed="true"[^>]*><span>Added<\/span>/);
  expect(markup).not.toContain('Updated model');
  expect(markup).not.toContain('Removed model');
  expect(markup).toContain('1 change shown');
  expect(markup).toContain('Example &lt;model>');
  expect(markup).toContain('New</span>');
  expect(markup).toContain('0</span><span class="cl-val-unit">tok/s</span>');
  expect(markup).toContain('No</span>');
  expect(markup).toContain('Yes</span>');
  expect(markup.match(/Deprecated/g)).toHaveLength(1);
  expect(markup).toContain('$1e-13');
  expect(markup).toContain('$2e-13');
  expect(markup).toContain('18 Oct 2026, 02:23 UTC');
  expect(markup).toContain('17 Oct 2026, 12:00 UTC');
});

it('groups repeated added efforts into one model row ordered from no reasoning up to max', () => {
  const [batch] = history.updates;
  const changes = ['xhigh', 'high', 'Non-reasoning', 'low'].map((effortLabel) => ({
    id: `neon-${effortLabel}`, name: 'Neon', effortLabel, kind: 'added' as const, fields: [],
  }));
  const markup = renderToStaticMarkup(<Changelog history={{ ...history, updates: [{ ...batch!, changes }] }} />);
  expect(markup.match(/<article /g)).toHaveLength(1);
  expect(markup).toContain('non-reasoning, low, high, xhigh');
});

it('shares a price table only when the effort variants have identical values', () => {
  const changes = ['low', 'medium', 'high'].map((effortLabel): ModelChange => ({
    id: `neon-${effortLabel}`,
    name: 'Neon',
    effortLabel,
    kind: 'added',
    fields: [{ field: 'inputPrice', before: 4, after: effortLabel === 'high' ? 6 : 5 }],
  }));
  const markup = renderToStaticMarkup(<Changelog history={{
    ...history,
    updates: [{ ...history.updates[0]!, changes }],
  }} />);
  expect(markup.match(/<article /g)).toHaveLength(2);
  expect(markup).toContain('low, medium');
  expect(markup).toContain('+25%');
  expect(markup).toContain('+50%');
});

it('counts each updated model once and separates timing-only updates from score changes', () => {
  const speed = { field: 'speed', before: 25, after: 31 } as const;
  const score = { field: 'intelligence', before: 63, after: 65 } as const;
  const change: ModelChange = { id: 'a', name: 'A', effortLabel: 'low', kind: 'updated', fields: [speed] };
  expect(countChanges([
    change,
    { ...change, id: 'a-high', effortLabel: 'high', fields: [speed, score] },
    { ...change, id: 'b', name: 'B', fields: [speed, { ...score, after: 63.00000000001 }] },
  ])).toMatchObject({ updated: 2, nonTiming: 1 });
});

it('explains the baseline without inventing historical additions', () => {
  const markup = renderToStaticMarkup(<Changelog history={{ ...history, updates: [] }} />);
  expect(markup).toContain('No changes recorded yet.');
  expect(markup).toContain('13 October 2026');
  expect(markup).not.toContain('<article');
});

it('adds digits only until close readings differ', () => {
  const [batch] = history.updates;
  const changes = [{
    id: 'close', name: 'Close model', effortLabel: 'High', kind: 'added' as const,
    fields: [
      { field: 'speed' as const, before: 107.848063389964, after: 107.818559423986 },
      { field: 'time' as const, before: 1453.0161325794907, after: 1683.25 },
      { field: 'codingTime' as const, before: 332.52, after: 332.61 },
    ],
  }];
  const markup = renderToStaticMarkup(<Changelog history={{ ...history, updates: [{ ...batch!, changes }] }} />);
  expect(markup).toContain('107.85');
  expect(markup).toContain('107.82');
  expect(markup).toContain('tok/s');
  expect(markup).toContain('24m 13s');
  expect(markup).toContain('5m 32.5s');
  expect(markup).toContain('5m 32.6s');
  expect(markup).not.toContain('107.848063389964');
});
