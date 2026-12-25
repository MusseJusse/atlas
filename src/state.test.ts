import { afterEach, describe, expect, it, vi } from 'vitest';
import { efforts } from './data/efforts';
import './models'; // Registers the family IDs that readSettings accepts.
import {
  defaultView,
  defaults,
  readExplicitView,
  readSavedView,
  readSettings,
  readView,
  saveView,
  VIEW_STORAGE_KEY,
  writeSettings,
} from './state';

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

describe('view defaults, URL overrides, and local persistence', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults to cost scatter unless the viewport is too cramped to fit a scatter plot', () => {
    expect(defaultView(false)).toBe('cost-intelligence');
    expect(defaultView(true)).toBe('intelligence');
    expect(readView('', { compact: false })).toBe('cost-intelligence');
    expect(readView('', { compact: true })).toBe('intelligence');
  });

  it('prefers explicit URL params over saved preference and viewport defaults', () => {
    expect(readExplicitView('')).toBeNull();
    expect(readExplicitView('?chart=unknown')).toBeNull();
    expect(readExplicitView('?chart=cost-intelligence')).toBe('cost-intelligence');
    expect(readExplicitView('?chart=tokens-task&scatter=false')).toBe('tokens-ranking');

    expect(readView('', { compact: true, saved: 'cost-intelligence' })).toBe('cost-intelligence');
    expect(readView('', { compact: false, saved: 'intelligence' })).toBe('intelligence');
    expect(readView('?chart=time-intelligence', { compact: true, saved: 'cost-task' })).toBe('time-intelligence');
    expect(readView('?chart=cost-intelligence', { compact: true, saved: 'intelligence' })).toBe('cost-intelligence');
    expect(readView('?chart=intelligence', { compact: false, saved: 'cost-intelligence' })).toBe('intelligence');
    expect(readView('?chart=unknown', { compact: true, saved: 'time-task' })).toBe('time-task');
  });

  it('omits chart param for the viewport default unless keeping an explicit override', () => {
    expect(writeSettings(defaults, 'intelligence', 'intelligence')).toBe('/');
    expect(writeSettings(defaults, 'cost-intelligence', 'intelligence')).toBe('?chart=cost-intelligence');
    expect(writeSettings(defaults, 'cost-intelligence', 'cost-intelligence', false)).toBe('/');
    expect(writeSettings(defaults, 'cost-intelligence', 'cost-intelligence', true)).toBe('?chart=cost-intelligence');
  });

  it('reads and writes valid views in localStorage and ignores invalid or unavailable storage', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
    });
    expect(readSavedView()).toBeNull();
    saveView('time-intelligence');
    expect(store.get(VIEW_STORAGE_KEY)).toBe('time-intelligence');
    expect(readSavedView()).toBe('time-intelligence');
    store.set(VIEW_STORAGE_KEY, 'not-a-view');
    expect(readSavedView()).toBeNull();

    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    });
    expect(() => saveView('intelligence')).not.toThrow();
    expect(readSavedView()).toBeNull();
  });
});
