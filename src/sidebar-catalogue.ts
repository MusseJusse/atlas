import { families, familyMap } from './models';
import { frontierFamilies, notableFamilies } from './model-presentation';

function ordered(ids: string[]) {
  return ids.flatMap((id) => {
    const family = familyMap.get(id);
    return family ? [family] : [];
  });
}

export const curatedSections = [
  { name: 'Frontier', items: ordered(frontierFamilies) },
  { name: 'Notable', items: ordered(notableFamilies) },
];

const curatedIds = new Set([...frontierFamilies, ...notableFamilies]);
const otherFamilies = families
  .filter((family) => !curatedIds.has(family.family))
  .toSorted(
    (a, b) =>
      a.model.labName.localeCompare(b.model.labName) ||
      (b.model.released ?? '').localeCompare(a.model.released ?? ''),
  );

/** Precomputed lowercase search haystack per family so typing never reallocates strings. */
export const searchableFamilies = families.map((family) => ({
  family,
  searchText: `${family.model.name} ${family.model.labName}`.toLowerCase(),
}));

function toSet(selected: string[] | ReadonlySet<string>): ReadonlySet<string> {
  return selected instanceof Set ? selected : new Set(selected);
}

export function selectedOtherFamilies(selected: string[] | ReadonlySet<string>) {
  const selectedSet = toSet(selected);
  return otherFamilies.filter((family) => selectedSet.has(family.family));
}

export function browseFamilies(selected: string[] | ReadonlySet<string>, showOpen: boolean, showOlder: boolean) {
  const selectedSet = toSet(selected);
  return otherFamilies.filter(
    (family) =>
      selectedSet.has(family.family) ||
      ((showOpen || !family.model.open) && (showOlder || !family.model.deprecated)),
  );
}
