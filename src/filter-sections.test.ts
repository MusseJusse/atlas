import { expect, it } from 'vitest';
import { filterReasoning } from './data/efforts';
import { defaultSelected } from './default-selected';
import { filterSections, labFilters, noFilter, representative } from './filter-sections';
import { families, familyMap, type Family } from './models';

const ids = (items: readonly Family[]) => items.map((family) => family.family);
const search = (query: string) => filterSections({ ...noFilter, query }, new Set())[0]!.items;
const others = (filter: Partial<typeof noFilter>, kept: string[] = []) =>
  filterSections({ ...noFilter, ...filter }, new Set(kept)).find((section) => section.name === 'Other')?.items ?? [];
const all = others({ browse: true, open: true, older: true });

it('ranks exact names first, then newer releases', () => {
  expect(search('deepseek-v4.1 flash')[0]?.model.name).toBe('DeepSeek V4.1 Flash');
  expect(search('opus5')[0]?.model.name).toBe('Claude Opus 5');
  expect(search('...')).toEqual([]);
  const dates = search('Anthropic').map(({ model }) => model.released ?? '');
  expect(dates.length).toBeGreaterThan(1);
  expect(dates).toEqual(dates.toSorted().reverse());
});

it('shows every default model, and lists each family exactly once', () => {
  const sections = filterSections({ ...noFilter, browse: true, open: true, older: true }, new Set());
  // A default missing upstream would silently vanish from the picker.
  expect(ids(sections[0]!.items)).toEqual(defaultSelected);
  const listed = sections.flatMap((section) => ids(section.items));
  expect(listed.toSorted()).toEqual(ids(families).toSorted());
});

it('hides open and older models until asked, unless they are kept', () => {
  const [open, older] = [all.find(({ model }) => model.open)!, all.find(({ model }) => model.deprecated)!];
  expect(others({ browse: true }).some(({ model }) => model.open || model.deprecated)).toBe(false);
  expect(others({ browse: true, open: true }).some(({ model }) => model.deprecated)).toBe(false);
  expect(others({}, [open.family, older.family])).toEqual(all.filter((family) => family === open || family === older));
  expect(others({})).toEqual([]);
});

it('narrows to selected models and to one lab', () => {
  const kept = new Set([all[0]!.family, defaultSelected[0]!]);
  expect(ids(filterSections({ ...noFilter, selectedOnly: true }, kept)[0]!.items)).toEqual([defaultSelected[0], all[0]!.family]);
  expect(labFilters.slice(0, 3).map(({ lab }) => lab)).toEqual(['openai', 'anthropic', 'google']);
  const [section] = filterSections({ ...noFilter, lab: 'deepseek' }, new Set());
  expect(section!.name).toBe('DeepSeek');
  expect(section!.items.every(({ model }) => model.lab === 'deepseek')).toBe(true);
});

it('quotes the highest visible level, falling back to a hidden one', () => {
  const { variants } = familyMap.get('gpt-6-3-astra')!;
  expect(representative(variants, filterReasoning(variants, ['none', 'max']), 'cost')?.effort).toBe('xhigh');
  expect(representative(variants, [], 'cost')?.intelligence).not.toBeNull();
  expect(representative(variants.map((model) => ({ ...model, intelligence: null, cost: null })), [], 'cost')).toBeUndefined();
});
