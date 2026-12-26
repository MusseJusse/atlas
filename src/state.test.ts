import { describe, expect, it } from 'vitest';
import { efforts } from './data/efforts';
import './models'; // Registers the family IDs that readSettings accepts.
import { defaultView, defaults, readSettings, readView, writeSettings } from './state';

describe('URL settings', () => {
  it('keeps combined bars off by default and round-trips explicit opt-in', () => {
    expect(defaults.combined).toBe(false);
    for (const search of ['', '?combined=false', '?combined=unknown']) expect(readSettings(search).combined).toBe(false);
    const settings = readSettings('?combined=true');
    expect(settings.combined).toBe(true);
    expect(readSettings(writeSettings(settings, 'intelligence'))).toEqual(settings);
    expect(writeSettings({ ...settings, combined: false }, 'cost-intelligence')).not.toContain('combined');
  });
  it('leaves default models and efforts out of the URL in any order', () => {
    const settings = { ...defaults, selected: defaults.selected.toReversed(), excluded: defaults.excluded.toReversed() };
    expect(writeSettings(settings, 'cost-intelligence')).toBe('/');
  });
  it('counts each known selected family once and preserves its first occurrence', () => {
    const [first, second] = defaults.selected;
    const settings = readSettings(
      `?selected=${first},unknown,${second},${first},,${second}`,
    );
    expect(settings.selected).toEqual([first, second]);
  });

  it('accepts every canonical effort once and discards unknown effort IDs', () => {
    const settings = readSettings(`?excluded=${[...efforts, 'unknown', ...efforts, ''].join(',')}`);
    expect(settings.excluded).toEqual(efforts);
  });

  it('normalizes old effort IDs into filter groups before deduplicating and writing URLs', () => {
    const settings = readSettings('?excluded=minimal,low,default,medium,minimal,unknown');
    expect(settings.excluded).toEqual(['low', 'medium']);
    const url = writeSettings(settings, 'cost-intelligence');
    expect(url).toBe('?excluded=low%2Cmedium');
    expect(readSettings(url)).toEqual(settings);
  });

  it('keeps known linear view IDs once in URL order', () => {
    const { linear } = readSettings(
      '?linear=tokens-task,unknown,cost-intelligence,tokens-task,,cost-intelligence',
    );
    expect(linear).toEqual(['tokens-task', 'cost-intelligence']);
  });

  it.each(['?selected=&excluded=&linear=', '?selected=unknown&excluded=unknown&linear=unknown'])(
    'round-trips explicit empty arrays after reading %s',
    (search) => {
      const settings = readSettings(search);
      expect(settings).toEqual({ ...defaults, selected: [], excluded: [], linear: [] });
      const url = writeSettings(settings, 'cost-intelligence');
      expect(url).toBe('?selected=&excluded=');
      expect(readSettings(url)).toEqual(settings);
    },
  );

  it('round-trips defaults without adding query parameters', () => {
    expect(readSettings('')).toEqual(defaults);
    expect(writeSettings(readSettings(''), 'cost-intelligence')).toBe('/');
    expect(readSettings('/')).toEqual(defaults);
  });

  it.each(['', '&sort=unknown', '&sort=asc', '&sort=desc'])(
    'round-trips normalized settings and preserves the sort choice %s',
    (sort) => {
      const [first, second] = defaults.selected;
      const search = `?selected=${second},${first},${second},unknown`
        + '&excluded=high,unknown,none,high&linear=tokens-task,unknown,tokens-task'
        + '&frontier=true&labels=false&grouped=false&scatter=false&chart=tokens-task'
        + sort;
      const settings = readSettings(search);
      expect(settings).toMatchObject({
        selected: [second, first],
        excluded: ['high', 'none'],
        linear: ['tokens-task'],
        frontier: true,
        labels: false,
        grouped: false,
        descending: sort === '&sort=asc' ? false : sort === '&sort=desc' ? true : null,
      });
      const url = writeSettings(settings, readView(search));
      expect(readSettings(url)).toEqual(settings);
      expect(readView(url)).toBe('tokens-ranking');
      expect(url).not.toContain('unknown');
    },
  );
});

describe('compact viewport default fallback', () => {
  it('defaults to cost scatter unless the viewport is too cramped to fit a scatter plot', () => {
    expect(defaultView(false)).toBe('cost-intelligence');
    expect(defaultView(true)).toBe('intelligence');
    expect(readView('', false)).toBe('cost-intelligence');
    expect(readView('', true)).toBe('intelligence');
  });

  it('prefers explicit URL chart params over the compact viewport fallback', () => {
    expect(readView('?chart=cost-intelligence', true)).toBe('cost-intelligence');
    expect(readView('?chart=time-intelligence', true)).toBe('time-intelligence');
    expect(readView('?chart=tokens-task&scatter=false', false)).toBe('tokens-ranking');
    expect(readView('?chart=unknown', true)).toBe('intelligence');
  });

  it('omits chart param only when matching the active viewport default', () => {
    expect(writeSettings(defaults, 'intelligence', 'intelligence')).toBe('/');
    expect(writeSettings(defaults, 'cost-intelligence', 'intelligence')).toBe('?chart=cost-intelligence');
    expect(writeSettings(defaults, 'cost-intelligence', 'cost-intelligence')).toBe('/');
  });
});

describe('local preference persistence, URL overrides, and stale-state fallback', () => {
  it('restores saved models, reasoning filters, and preferred chart when the URL has no benchmark params', () => {
    const [first, second] = defaults.selected;
    const saved = {
      selected: [second, first],
      excluded: [] as string[],
      chart: 'tokens-task' as const,
    };

    for (const search of ['', '/', '?utm_source=share']) {
      expect(readSettings(search, saved)).toEqual({
        ...defaults,
        selected: [second, first],
        excluded: [],
      });
      expect(readView(search, false, saved)).toBe('tokens-task');
      expect(readView(search, true, saved)).toBe('tokens-task');
    }
  });

  it('always gives explicit URL query parameters precedence over saved local preferences', () => {
    const [first, second] = defaults.selected;
    const saved = {
      selected: [second],
      excluded: ['low'],
      chart: 'intelligence' as const,
    };

    // Full explicit URL params override saved values.
    expect(readSettings(`?selected=${first}&excluded=high`, saved)).toMatchObject({
      selected: [first],
      excluded: ['high'],
    });
    expect(readView('?chart=time-intelligence', false, saved)).toBe('time-intelligence');

    // Partial shared URLs treat omitted params as defaults (matching writeSettings) rather than leaking local prefs.
    expect(readSettings(`?selected=${first}`, saved)).toMatchObject({
      selected: [first],
      excluded: defaults.excluded,
    });
    expect(readView(`?selected=${first}`, false, saved)).toBe('cost-intelligence');
    expect(readSettings('?chart=cost-task', saved)).toEqual(defaults);
    expect(readSettings('?frontier=true', saved)).toEqual({ ...defaults, frontier: true });
    expect(readView('?frontier=true', false, saved)).toBe('cost-intelligence');

    // Explicit empty or unknown URL params also override saved local preferences.
    expect(readSettings('?selected=&excluded=', saved)).toMatchObject({
      selected: [],
      excluded: [],
    });
    expect(readView('?chart=unknown', true, saved)).toBe('intelligence');
    expect(readView('?chart=unknown', false, saved)).toBe('cost-intelligence');
  });

  it('degrades gracefully when saved model IDs, reasoning filters, or chart IDs are stale', () => {
    const [first, second] = defaults.selected;

    // Partially stale model list keeps valid models in order.
    expect(
      readSettings('', { selected: ['retired-model-v1', second, 'also-gone', first, second] }).selected,
    ).toEqual([second, first]);

    // Completely stale model list falls back to defaultSelected rather than rendering an empty chart.
    expect(readSettings('', { selected: ['retired-model-v1', 'retired-model-v2'] }).selected).toEqual(
      defaults.selected,
    );

    // Legacy reasoning IDs normalize and unknown ones drop; all-stale falls back to default exclusions.
    expect(readSettings('', { excluded: ['minimal', 'obsolete-effort', 'persistent'] }).excluded).toEqual([
      'low',
      'max',
    ]);
    expect(readSettings('', { excluded: ['obsolete-effort'] }).excluded).toEqual(defaults.excluded);

    // Stale chart ID falls back to viewport default.
    expect(readView('', false, { chart: 'removed-chart' as never })).toBe('cost-intelligence');
    expect(readView('', true, { chart: 'removed-chart' as never })).toBe('intelligence');
  });
});
