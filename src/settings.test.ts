import { beforeEach, expect, it, vi } from 'vitest';
import { efforts } from './data/efforts';
import { savePreferences } from './preferences';
import { defaults, readSettings, settingsUrl, sortOrder } from './settings';
import { memoryStorage } from './test-storage';

beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()));

const standard = { ...defaults, view: 'cost-intelligence' } as const;
const [first, second] = defaults.selected;

it('keeps defaults out of the URL, whatever order they are in', () => {
  expect(readSettings('?utm_source=share')).toEqual(standard);
  expect(settingsUrl({ ...standard, selected: defaults.selected.toReversed(), excluded: defaults.excluded.toReversed() })).toBe('/');
});

it('round-trips every setting', () => {
  const settings = {
    view: 'tokens-ranking', selected: [second!, first!], excluded: [], frontier: true, labels: false, bars: 'combined', sort: 'desc',
    linear: ['tokens-task'], pricing: { mode: 'subscription', plans: { openai: 'ChatGPT Plus' }, countResets: true },
  } as const;
  expect(readSettings(settingsUrl(settings))).toEqual(settings);
  expect(readSettings(settingsUrl({ ...settings, bars: 'separate' })).bars).toBe('separate');
});

it('drops unknown and repeated values, and keeps explicitly empty lists', () => {
  expect(readSettings(`?selected=${first},unknown,${second},${first},&excluded=minimal,low,default,unknown&linear=tokens-task,unknown,tokens-task&sort=unknown&plan=openai:nope`))
    .toEqual({ ...standard, selected: [first, second], excluded: ['low', 'medium'], linear: ['tokens-task'] });
  expect(readSettings(`?excluded=${efforts.join(',')}`).excluded).toEqual(efforts);
  expect(settingsUrl(readSettings('?selected=&excluded=unknown'))).toBe('?selected=&excluded=');
});

it('still opens links from before the axis menus', () => {
  expect(readSettings('?chart=tokens-task&scatter=false').view).toBe('tokens-ranking');
});

it('fills in saved preferences only when the URL sets nothing', () => {
  savePreferences({ selected: [second!], excluded: ['low'], chart: 'intelligence' });
  expect(readSettings('')).toEqual({ ...standard, selected: [second], excluded: ['low'], view: 'intelligence' });
  // A shared link describes the whole view, so whatever it leaves out is a default.
  expect(readSettings('?frontier=true')).toEqual({ ...standard, frontier: true });
  expect(readSettings('?chart=unknown')).toEqual(standard);
});

it('puts the better end first on phones until an order is chosen', () => {
  expect(sortOrder('intelligence', true, null)).toBe('desc');
  expect(sortOrder('intelligence', false, null)).toBe('asc');
  expect(sortOrder('cost', true, null)).toBe('asc');
  expect(sortOrder('cost', true, 'desc')).toBe('desc');
});
