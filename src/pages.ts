import type { ReactNode } from 'react';
import { LoadFailed } from './LoadFailed';

type Page = () => ReactNode;

const pages = {
  benchmarks: { title: 'Atlas · AI model benchmarks', load: () => import('./Benchmarks').then((page) => page.Benchmarks) },
  efficiency: { title: 'Atlas · Efficiency', load: () => import('./Efficiency').then((page) => page.Efficiency) },
  compare: { title: 'Atlas · Compare models', load: () => import('./Compare').then((page) => page.Compare) },
  changelog: { title: 'Atlas · Changelog', load: () => import('./Changelog').then((page) => page.Changelog) },
} as const satisfies Record<string, { title: string; load: () => Promise<Page> }>;
export type PageId = keyof typeof pages;
export type LoadedPage = { title: string; Page: Page };

function isPage(id: string | null): id is PageId {
  return id !== null && Object.hasOwn(pages, id);
}

/** Load the page a query string names. A failed download loads the reload prompt instead. */
export async function loadPage(search: string): Promise<LoadedPage> {
  const id = new URLSearchParams(search).get('page');
  const { title, load } = pages[isPage(id) ? id : 'benchmarks'];
  return { title, Page: await load().catch(() => LoadFailed) };
}

/** Spread on in-app links, so the next page is usually downloaded before the click. */
export function pageLink(href: string) {
  const preload = () => void loadPage(href.slice(href.indexOf('?')));
  return { href, onPointerEnter: preload, onFocus: preload, onTouchStart: preload };
}

/** Compare, with this model and reasoning level on the left. */
export function compareHref(model: { family: string; effort: string }) {
  return `?page=compare&left=${encodeURIComponent(`${model.family}-${model.effort}`)}`;
}
