import { views, type ViewId } from './chart-definitions';
import { effortGroup, efforts } from './data/efforts';
import { defaultSelected } from './default-selected';

export const PREFERENCES_STORAGE_KEY = 'atlas-preferences';

const PREFERENCES_VERSION = 1;
export const defaultExcluded = ['none', 'max'] as const;
const validViewIds = new Set<string>(views.map((view) => view.id));
const validEfforts = new Set<string>(efforts);

export const BENCHMARK_QUERY_PARAMS = [
  'selected',
  'excluded',
  'chart',
  'scatter',
  'pricing',
  'plan',
  'resets',
  'frontier',
  'labels',
  'grouped',
  'combined',
  'sort',
  'linear',
] as const;

export const COMPARE_QUERY_PARAMS = ['left', 'right'] as const;

export type SavedComparePair = {
  left: string;
  right: string;
};

export type SavedPreferences = {
  selected?: string[];
  excluded?: string[];
  chart?: ViewId;
  compare?: SavedComparePair;
};

export type BenchmarkPreferencePatch = {
  selected?: readonly string[];
  excluded?: readonly string[];
  chart?: ViewId | undefined;
};

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function sameIds(ids: readonly string[], others: readonly string[]) {
  return ids.length === others.length && ids.every((id) => others.includes(id));
}

function cleanStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const strings = value.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
  if (value.length > 0 && strings.length === 0) return undefined;
  return [...new Set(strings)];
}

export function hasBenchmarkQueryParams(search: string): boolean {
  const params = new URLSearchParams(search);
  return BENCHMARK_QUERY_PARAMS.some((key) => params.has(key));
}

export function hasCompareQueryParams(search: string): boolean {
  const params = new URLSearchParams(search);
  return COMPARE_QUERY_PARAMS.some((key) => params.has(key));
}

export function hasSavedBenchmarkPreferences(saved: SavedPreferences): boolean {
  return saved.selected !== undefined || saved.excluded !== undefined || saved.chart !== undefined;
}

export function readSavedPreferences(storage?: Pick<Storage, 'getItem'> | null): SavedPreferences {
  const target = storage !== undefined ? storage : resolveStorage();
  if (!target) return {};
  try {
    const raw = target.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const record = parsed as Record<string, unknown>;
    if (record.version !== undefined && record.version !== PREFERENCES_VERSION) return {};

    const result: SavedPreferences = {};
    const selected = cleanStringList(record.selected);
    if (selected && selected.length > 0) result.selected = selected;

    const excluded = cleanStringList(record.excluded);
    if (excluded !== undefined) result.excluded = excluded;

    if (typeof record.chart === 'string' && validViewIds.has(record.chart)) {
      result.chart = record.chart as ViewId;
    }

    if (record.compare && typeof record.compare === 'object' && !Array.isArray(record.compare)) {
      const compare = record.compare as Record<string, unknown>;
      const left = typeof compare.left === 'string' ? compare.left.trim() : '';
      const right = typeof compare.right === 'string' ? compare.right.trim() : '';
      if (left || right) result.compare = { left, right };
    }

    return result;
  } catch {
    return {};
  }
}

export function writeSavedPreferences(
  preferences: SavedPreferences,
  storage?: Pick<Storage, 'setItem' | 'removeItem'> | null,
): void {
  const target = storage !== undefined ? storage : resolveStorage();
  if (!target) return;
  const payload: Record<string, unknown> = { version: PREFERENCES_VERSION };
  let hasAny = false;
  if (preferences.selected?.length) {
    payload.selected = [...new Set(preferences.selected)];
    hasAny = true;
  }
  if (preferences.excluded !== undefined) {
    payload.excluded = [...new Set(preferences.excluded)];
    hasAny = true;
  }
  if (preferences.chart && validViewIds.has(preferences.chart)) {
    payload.chart = preferences.chart;
    hasAny = true;
  }
  if (preferences.compare && (preferences.compare.left || preferences.compare.right)) {
    payload.compare = { left: preferences.compare.left, right: preferences.compare.right };
    hasAny = true;
  }
  try {
    if (hasAny) target.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(payload));
    else target.removeItem(PREFERENCES_STORAGE_KEY);
  } catch {
    /* Preferences stay functional in memory when storage is unavailable or full. */
  }
}

export function saveBenchmarkPreferences(
  patch: BenchmarkPreferencePatch,
  storage?: StorageLike | null,
): SavedPreferences {
  const current = readSavedPreferences(storage);
  const next: SavedPreferences = { ...current };

  if ('selected' in patch) {
    const selected = patch.selected ? [...new Set(patch.selected.filter(Boolean))] : [];
    if (!selected.length || sameIds(selected, defaultSelected)) delete next.selected;
    else next.selected = selected;
  }

  if ('excluded' in patch) {
    const normalized = patch.excluded
      ? [...new Set(patch.excluded.map(effortGroup))].filter((id) => validEfforts.has(id))
      : [];
    if (normalized.length === validEfforts.size || sameIds(normalized, defaultExcluded)) delete next.excluded;
    else next.excluded = normalized;
  }

  if ('chart' in patch) {
    if (patch.chart && validViewIds.has(patch.chart)) next.chart = patch.chart;
    else delete next.chart;
  }

  writeSavedPreferences(next, storage);
  return next;
}

export function saveComparePreference(
  pair: SavedComparePair | undefined,
  storage?: StorageLike | null,
): SavedPreferences {
  const current = readSavedPreferences(storage);
  const next: SavedPreferences = { ...current };
  const left = pair?.left.trim() ?? '';
  const right = pair?.right.trim() ?? '';
  if (left && right) next.compare = { left, right };
  else delete next.compare;
  writeSavedPreferences(next, storage);
  return next;
}
