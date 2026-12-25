import { views, type ViewId } from './chart-definitions';

export const VIEW_STORAGE_KEY = 'benchmark-view';
export const PHONE_MEDIA_QUERY = '(max-width: 600px)';

export function isPhoneViewport() {
  return typeof matchMedia === 'function' && matchMedia(PHONE_MEDIA_QUERY).matches;
}

/** Mobile defaults to the ranked intelligence list; desktop opens on cost vs intelligence scatter. */
export function defaultView(phone: boolean): ViewId {
  return phone ? 'intelligence' : views[0].id;
}

export function isKnownView(value: string | null): value is ViewId {
  return value !== null && views.some((view) => view.id === value);
}

/** Read an explicit chart view from URL search parameters, or null if absent/invalid. */
export function readExplicitView(search: string): ViewId | null {
  const params = new URLSearchParams(search);
  const id = params.get('chart');
  // Before axis menus, tokens bars were the tokens-task view with scatter turned off.
  if (id === 'tokens-task' && params.get('scatter') === 'false') return 'tokens-ranking';
  return isKnownView(id) ? id : null;
}

/** Read the user's locally saved preferred view, if storage is available and valid. */
export function readSavedView(): ViewId | null {
  try {
    const stored = typeof localStorage === 'undefined' ? null : localStorage.getItem(VIEW_STORAGE_KEY);
    return isKnownView(stored) ? stored : null;
  } catch {
    return null;
  }
}

/** Persist the user's preferred view locally without requiring an account. */
export function saveView(view: ViewId) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(VIEW_STORAGE_KEY, view);
  } catch {
    /* View selection still works when storage is unavailable. */
  }
}

/**
 * Resolve the active benchmark view.
 * Precedence: explicit URL parameter > locally saved preference > viewport default.
 */
export function readView(
  search: string,
  options?: { phone?: boolean; saved?: ViewId | null },
): ViewId {
  const explicit = readExplicitView(search);
  if (explicit) return explicit;
  if (options?.saved) return options.saved;
  return defaultView(options?.phone ?? false);
}
