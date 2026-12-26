import { views, type ViewId } from './chart-definitions';
import { hasBenchmarkQueryParams, type SavedPreferences } from './preferences';

/** Only fall back from scatter to rankings when the viewport is too cramped to show a 2D scatter plot legibly. */
export const COMPACT_SCATTER_FALLBACK_QUERY = '(max-width: 299px), (max-height: 359px)';

export function isCompactViewport() {
  return typeof matchMedia === 'function' && matchMedia(COMPACT_SCATTER_FALLBACK_QUERY).matches;
}

/** Keep the scatter plot as default whenever the screen can fit it; fall back to rankings only on ultra-cramped viewports. */
export function defaultView(compact: boolean): ViewId {
  return compact ? 'intelligence' : views[0].id;
}

/** Resolve the active benchmark view: explicit URL parameters always override saved preferences and viewport defaults. */
export function readView(search: string, compact = false, saved?: SavedPreferences): ViewId {
  const params = new URLSearchParams(search);
  const id = params.get('chart');
  // Before axis menus, tokens bars were the tokens-task view with scatter turned off.
  if (id === 'tokens-task' && params.get('scatter') === 'false') return 'tokens-ranking';
  const explicit = views.find((view) => view.id === id)?.id;
  if (explicit) return explicit;
  if (!hasBenchmarkQueryParams(search) && saved?.chart) {
    const preferred = views.find((view) => view.id === saved.chart)?.id;
    if (preferred) return preferred;
  }
  return defaultView(compact);
}
