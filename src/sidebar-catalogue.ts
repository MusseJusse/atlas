import { families, familyMap } from './models';
import { frontierFamilies, notableFamilies, searchRank } from './model-presentation';

export function searchFamilies(query: string) {
  return families
    .flatMap((item) => {
      const rank = searchRank(item.model, query);
      return rank === null ? [] : [{ item, rank }];
    })
    .sort((a, b) =>
      a.rank - b.rank ||
      (b.item.model.released ?? '').localeCompare(a.item.model.released ?? '') ||
      a.item.family.localeCompare(b.item.family),
    )
    .map(({ item }) => item);
}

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

export function selectedOtherFamilies(selected: ReadonlySet<string>) {
  return otherFamilies.filter((family) => selected.has(family.family));
}

export function browseFamilies(selected: ReadonlySet<string>, showOpen: boolean, showOlder: boolean) {
  return otherFamilies.filter(
    (family) =>
      selected.has(family.family) ||
      ((showOpen || !family.model.open) && (showOlder || !family.model.deprecated)),
  );
}
