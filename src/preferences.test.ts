import { describe, expect, it } from 'vitest';
import { defaultSelected } from './default-selected';
import {
  PREFERENCES_STORAGE_KEY,
  hasBenchmarkQueryParams,
  hasCompareQueryParams,
  hasSavedBenchmarkPreferences,
  readSavedPreferences,
  saveBenchmarkPreferences,
  saveComparePreference,
  writeSavedPreferences,
} from './preferences';

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); },
  };
}

describe('preferences storage', () => {
  it('persists selected models, reasoning filters, preferred chart, and compare pair independently', () => {
    const storage = memoryStorage();

    saveBenchmarkPreferences({ selected: ['gpt-6-3-astra', 'claude-opus-5-5', 'gpt-6-3-astra'] }, storage);
    saveBenchmarkPreferences({ excluded: ['minimal', 'none'] }, storage);
    saveBenchmarkPreferences({ chart: 'tokens-task' }, storage);
    saveComparePreference({ left: 'gemini-4-neon-low', right: 'gpt-6-3-astra-medium' }, storage);

    expect(readSavedPreferences(storage)).toEqual({
      selected: ['gpt-6-3-astra', 'claude-opus-5-5'],
      excluded: ['low', 'none'],
      chart: 'tokens-task',
      compare: { left: 'gemini-4-neon-low', right: 'gpt-6-3-astra-medium' },
    });
    expect(hasSavedBenchmarkPreferences(readSavedPreferences(storage))).toBe(true);
  });

  it('preserves explicit empty reasoning exclusions (all reasoning levels enabled)', () => {
    const storage = memoryStorage();

    saveBenchmarkPreferences({ excluded: [] }, storage);
    expect(readSavedPreferences(storage)).toEqual({ excluded: [] });
  });

  it('removes defaults and cleans up storage once all preferences return to default', () => {
    const storage = memoryStorage();

    saveBenchmarkPreferences({
      selected: ['gpt-6-3-astra'],
      excluded: [],
      chart: 'intelligence',
    }, storage);
    saveComparePreference({ left: 'gpt-6-3-astra-low', right: 'claude-opus-5-5-high' }, storage);

    // Resetting benchmarks back to defaults (in any order) keeps compare intact.
    saveBenchmarkPreferences({
      selected: defaultSelected.toReversed(),
      excluded: ['max', 'none'],
      chart: undefined,
    }, storage);
    expect(readSavedPreferences(storage)).toEqual({
      compare: { left: 'gpt-6-3-astra-low', right: 'claude-opus-5-5-high' },
    });
    expect(hasSavedBenchmarkPreferences(readSavedPreferences(storage))).toBe(false);

    // Clearing compare removes the storage key altogether.
    saveComparePreference(undefined, storage);
    expect(storage.map.has(PREFERENCES_STORAGE_KEY)).toBe(false);
    expect(readSavedPreferences(storage)).toEqual({});
  });

  it('does not persist an empty model selection or all-excluded reasoning filters so returning visits degrade cleanly to defaults', () => {
    const storage = memoryStorage();
    saveBenchmarkPreferences({ selected: ['gpt-6-3-astra'], excluded: ['low'] }, storage);
    saveBenchmarkPreferences({ selected: [] }, storage);
    expect(readSavedPreferences(storage)).toEqual({ excluded: ['low'] });
    saveBenchmarkPreferences({ excluded: ['none', 'low', 'medium', 'high', 'xhigh', 'max'] }, storage);
    expect(readSavedPreferences(storage)).toEqual({});
  });

  it('handles malformed, wrong-version, and partially invalid stored payloads without throwing', () => {
    for (const raw of [
      '{not-json',
      'null',
      '[]',
      '"hello"',
      JSON.stringify({ version: 99, chart: 'intelligence' }),
    ]) {
      expect(readSavedPreferences(memoryStorage({ [PREFERENCES_STORAGE_KEY]: raw }))).toEqual({});
    }

    const partial = memoryStorage({
      [PREFERENCES_STORAGE_KEY]: JSON.stringify({
        version: 1,
        selected: [123, '', 'gpt-6-3-astra', null, 'stale-model'],
        excluded: [42, 'low'],
        chart: 'removed-chart',
        compare: { left: '  gpt-6-3-astra-high  ', right: 42 },
      }),
    });
    expect(readSavedPreferences(partial)).toEqual({
      selected: ['gpt-6-3-astra', 'stale-model'],
      excluded: ['low'],
      compare: { left: 'gpt-6-3-astra-high', right: '' },
    });

    const garbageArrays = memoryStorage({
      [PREFERENCES_STORAGE_KEY]: JSON.stringify({
        version: 1,
        selected: [123, null],
        excluded: [false, {}],
        compare: { left: '', right: '' },
      }),
    });
    expect(readSavedPreferences(garbageArrays)).toEqual({});
  });

  it('ignores storage exceptions gracefully', () => {
    const failing = {
      getItem: () => { throw new Error('SecurityError'); },
      setItem: () => { throw new Error('QuotaExceededError'); },
      removeItem: () => { throw new Error('SecurityError'); },
    };
    expect(readSavedPreferences(failing)).toEqual({});
    expect(() => writeSavedPreferences({ chart: 'intelligence' }, failing)).not.toThrow();
    expect(() => saveBenchmarkPreferences({ chart: 'intelligence' }, failing)).not.toThrow();
    expect(() => saveComparePreference({ left: 'a', right: 'b' }, failing)).not.toThrow();
  });

  it('distinguishes explicit benchmark/compare query parameters from unrelated tracking params', () => {
    expect(hasBenchmarkQueryParams('')).toBe(false);
    expect(hasBenchmarkQueryParams('?utm_source=newsletter&ref=hn')).toBe(false);
    expect(hasBenchmarkQueryParams('?page=benchmarks')).toBe(false);
    expect(hasBenchmarkQueryParams('?selected=gpt-6-3-astra')).toBe(true);
    expect(hasBenchmarkQueryParams('?excluded=')).toBe(true);
    expect(hasBenchmarkQueryParams('?chart=intelligence')).toBe(true);
    expect(hasBenchmarkQueryParams('?frontier=true')).toBe(true);
    expect(hasBenchmarkQueryParams('?pricing=subscription')).toBe(true);

    expect(hasCompareQueryParams('?page=compare')).toBe(false);
    expect(hasCompareQueryParams('?page=compare&utm_source=x')).toBe(false);
    expect(hasCompareQueryParams('?page=compare&left=gpt-6-3-astra-high')).toBe(true);
    expect(hasCompareQueryParams('?page=compare&right=claude-opus-5-5-max')).toBe(true);
  });
});
