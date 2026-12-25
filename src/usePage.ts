import { useEffect } from 'preact/hooks';

let navigated = false;

/** Call when an in-app link swaps pages, so the next page takes keyboard focus instead of leaving it on <body>. */
export function markNavigation() {
  navigated = true;
}

/** True when a plain `/` press should open or focus the page's model search. */
export function isSearchShortcut(event: KeyboardEvent) {
  const { target } = event;
  const typing =
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement || (target instanceof HTMLElement && target.isContentEditable);
  // A modal sheet such as chart settings owns the keyboard while it's open.
  const dialogOpen = document.querySelector('dialog[open]') !== null;
  return event.key === '/' && !typing && !dialogOpen && !event.metaKey && !event.ctrlKey && !event.altKey;
}

/** Sets the tab title, and after in-app navigation moves focus to the page's <main>. */
export function usePage(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
  useEffect(() => {
    if (!navigated) return;
    navigated = false;
    document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true });
  }, []);
}
