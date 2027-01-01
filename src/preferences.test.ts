import { beforeEach, expect, it, vi } from 'vitest';
import { efforts } from './data/efforts';
import { defaultSelected } from './default-selected';
import { readPreferences, savePreferences } from './preferences';
import { memoryStorage } from './test-storage';

const key = 'atlas-preferences';
const store = (stored: unknown) => vi.stubGlobal('localStorage', memoryStorage({ [key]: JSON.stringify(stored) }));
beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()));

it('saves each preference without touching the others', () => {
  const compare = { left: 'gemini-4-neon-low', right: 'gpt-6-3-astra-medium' };
  savePreferences({ selected: ['gpt-6-3-astra', 'claude-opus-5-5', 'gpt-6-3-astra'] });
  savePreferences({ excluded: ['minimal', 'none'] });
  savePreferences({ chart: 'tokens-task' });
  savePreferences({ compare });
  expect(readPreferences()).toEqual({ selected: ['gpt-6-3-astra', 'claude-opus-5-5'], excluded: ['low', 'none'], chart: 'tokens-task', compare });
});

it('stores nothing for defaults or for choices that would leave an empty chart', () => {
  savePreferences({ selected: ['gpt-6-3-astra'], excluded: [], chart: 'intelligence' });
  expect(readPreferences().excluded).toEqual([]);
  savePreferences({ selected: defaultSelected.toReversed(), excluded: ['max', 'none'], chart: undefined });
  expect(localStorage.getItem(key)).toBeNull();
  savePreferences({ selected: [], excluded: efforts });
  expect(localStorage.getItem(key)).toBeNull();
});

it('drops malformed and stale values', () => {
  for (const stored of [null, [], 'hello', { selected: 'gpt-6-3-astra', excluded: [false], chart: 'removed', compare: null }]) {
    store(stored);
    expect(readPreferences()).toEqual({});
  }
  store({ selected: [123, 'gpt-6-3-astra', null, 'retired'], excluded: [42, 'low'] });
  expect(readPreferences()).toEqual({ selected: ['gpt-6-3-astra'], excluded: ['low'] });
});

it('works without storage', () => {
  const fail = () => { throw new Error('SecurityError'); };
  vi.stubGlobal('localStorage', { getItem: fail, setItem: fail, removeItem: fail });
  expect(() => savePreferences({ chart: 'intelligence' })).not.toThrow();
  expect(readPreferences()).toEqual({});
});
