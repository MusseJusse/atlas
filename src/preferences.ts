import { effortGroup, efforts } from './data/efforts';
import { defaultSelected } from './default-selected';
import { familyIds } from './models';
import { viewIds, type ViewId } from './views';

const storageKey = 'atlas-preferences';
export const defaultExcluded: readonly string[] = ['none', 'max'];

/** What a returning visitor gets back. A missing key means the default. */
type Preferences = {
  selected?: readonly string[];
  excluded?: readonly string[];
  chart?: ViewId;
  compare?: { left: string; right: string };
};
type Stored = Partial<Record<keyof Preferences, unknown>>;

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Keep known IDs once, in the order they first appeared. */
export function knownIds<Id extends string>(ids: readonly unknown[], known: readonly Id[]): Id[] {
  const byId = new Map<unknown, Id>(known.map((id) => [id, id]));
  return [...new Set(ids)].flatMap((id) => byId.get(id) ?? []);
}

export function knownEfforts(ids: readonly unknown[]) {
  return knownIds(ids.map((id) => effortGroup(String(id))), efforts);
}

/** Turning a default off and on again moves it to the end, so order doesn't count. */
export function sameIds(ids: readonly string[], others: readonly string[]) {
  const known = new Set(others);
  return ids.length === others.length && ids.every((id) => known.has(id));
}

/** Drop defaults, stale IDs, and choices that would leave nothing to show. */
function normalize(stored: Stored): Preferences {
  const selected = knownIds(list(stored.selected), familyIds);
  const excluded = knownEfforts(list(stored.excluded));
  const showsAll = Array.isArray(stored.excluded) && stored.excluded.length === 0;
  const hidesSome = excluded.length > 0 && excluded.length < efforts.length && !sameIds(excluded, defaultExcluded);
  const [chart] = knownIds([stored.chart], viewIds);
  const { left = '', right = '' }: { left?: unknown; right?: unknown } = Object(stored.compare);
  return {
    ...(selected.length > 0 && !sameIds(selected, defaultSelected) && { selected }),
    ...((showsAll || hidesSome) && { excluded }),
    ...(chart && { chart }),
    ...(Boolean(left || right) && { compare: { left: String(left), right: String(right) } }),
  };
}

export function readPreferences(): Preferences {
  try {
    return normalize(JSON.parse(localStorage.getItem(storageKey) ?? '{}'));
  } catch {
    return {};
  }
}

export function savePreferences(patch: Preferences) {
  const next = normalize({ ...readPreferences(), ...patch });
  try {
    if (Object.keys(next).length) localStorage.setItem(storageKey, JSON.stringify({ version: 1, ...next }));
    else localStorage.removeItem(storageKey);
  } catch {
    /* Preferences still work in memory when storage is unavailable or full. */
  }
}
