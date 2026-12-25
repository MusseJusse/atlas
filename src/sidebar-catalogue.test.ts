import { expect, it } from 'vitest';
import { families } from './models';
import { frontierFamilies, notableFamilies } from './model-presentation';
import { browseFamilies, curatedSections, searchFamilies, selectedOtherFamilies } from './sidebar-catalogue';

it.each(['DeepSeek', 'Anthropic'])('lists recent releases first for %s', (lab) => {
  const results = searchFamilies(lab).filter(({ model }) => model.labName === lab);
  const dates = results.map(({ model }) => model.released ?? '');
  expect(dates.length).toBeGreaterThan(1);
  expect(dates).toEqual(dates.toSorted().reverse());
});

it('puts an older exact name or picker label ahead of newer versions', () => {
  expect(searchFamilies('deepseek-v4.1 flash')[0]?.model.name).toBe('DeepSeek V4.1 Flash');
  expect(searchFamilies('opus5')[0]?.model.name).toBe('Claude Opus 5');
  expect(searchFamilies('...')).toEqual([]);
});

it('preserves curated order and keeps every other family in lab and release order', () => {
  expect(curatedSections.map((section) => section.name)).toEqual(['Frontier', 'Notable']);
  // Every default must exist upstream, or it silently vanishes from the picker.
  expect(curatedSections[0]!.items.map((family) => family.family)).toEqual(frontierFamilies);
  for (const [index, ids] of [frontierFamilies, notableFamilies].entries()) {
    expect(curatedSections[index]!.items.map((family) => family.family)).toEqual(
      ids.filter((id) => families.some((family) => family.family === id)),
    );
  }
  const curated = curatedSections.flatMap((section) => section.items);
  const others = browseFamilies(new Set(), true, true);
  expect(new Set([...curated, ...others])).toEqual(new Set(families));
  expect(others.some((family) => curated.includes(family))).toBe(false);
  for (const [index, family] of others.entries()) {
    const previous = others[index - 1];
    if (!previous) continue;
    expect(previous.model.labName.localeCompare(family.model.labName)).toBeLessThanOrEqual(0);
    if (previous.model.labName === family.model.labName) {
      expect((previous.model.released ?? '').localeCompare(family.model.released ?? ''))
        .toBeGreaterThanOrEqual(0);
    }
  }
});

it('requires the matching browse toggles for unselected open and older families', () => {
  const all = browseFamilies(new Set(), true, true);
  const openOnly = all.find((family) => family.model.open && !family.model.deprecated)!;
  const olderOnly = all.find((family) => !family.model.open && family.model.deprecated)!;
  const both = all.find((family) => family.model.open && family.model.deprecated)!;
  const none = browseFamilies(new Set(), false, false);
  expect(none.some((family) => family.model.open || family.model.deprecated)).toBe(false);
  expect(browseFamilies(new Set(), true, false)).toContain(openOnly);
  expect(browseFamilies(new Set(), true, false).some((family) => family.model.deprecated)).toBe(false);
  expect(browseFamilies(new Set(), false, true)).toContain(olderOnly);
  expect(browseFamilies(new Set(), false, true).some((family) => family.model.open)).toBe(false);
  expect(all).toContain(both);
});

it('keeps selected families visible with either toggle off and filters them after deselection', () => {
  const all = browseFamilies(new Set(), true, true);
  const selected = new Set(all.map((family) => family.family));
  for (const showOpen of [false, true]) {
    for (const showOlder of [false, true]) {
      expect(browseFamilies(selected, showOpen, showOlder)).toEqual(all);
    }
  }
  const hidden = [
    all.find((family) => family.model.open)!,
    all.find((family) => family.model.deprecated)!,
  ];
  for (const family of hidden) {
    expect(browseFamilies(new Set([family.family]), false, false)).toContain(family);
    expect(browseFamilies(new Set(), false, false)).not.toContain(family);
  }
});

it('returns only selected non-curated families for the Other section', () => {
  const other = browseFamilies(new Set(), true, true)[0]!;
  expect(selectedOtherFamilies(new Set())).toEqual([]);
  expect(selectedOtherFamilies(new Set([frontierFamilies[0]!, other.family]))).toEqual([other]);
  expect(selectedOtherFamilies(new Set([frontierFamilies[0]!]))).toEqual([]);
});
