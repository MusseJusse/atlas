import { useLayoutEffect, useState } from 'preact/hooks';
import { loadPage, type LoadedPage } from './pages';

/** `visit` remounts the page on every navigation, so pages read the URL once, when they mount. */
type Route = LoadedPage & { visit: number; arrivedBy: 'load' | 'history' | 'link' };

/** The in-app URL a plain left click should open, or null to leave the click to the browser. */
function linkTarget(event: MouseEvent) {
  const link = event.target instanceof Element ? event.target.closest('a') : null;
  const plain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.defaultPrevented;
  const inApp = link?.origin === location.origin && link.pathname === '/' && !link.target;
  return plain && inApp ? link : null;
}

export function App({ initial }: { initial: LoadedPage }) {
  const [route, setRoute] = useState<Route>({ ...initial, visit: 0, arrivedBy: 'load' });
  const { Page, title, visit, arrivedBy } = route;

  useLayoutEffect(() => {
    document.title = title;
    if (arrivedBy !== 'link') return;
    // In the same frame as the new page, so the previous one never flashes at the top.
    scrollTo(0, 0);
    document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true });
  }, [route]);

  // A layout effect, so a Back pressed as soon as the page appears still counts.
  useLayoutEffect(() => {
    let latest = 0;
    /** Keep the current page on screen until the next one loads. A newer navigation wins. */
    async function open(search: string, arrivedBy: Route['arrivedBy'], commit?: () => void) {
      const visit = ++latest;
      const loaded = await loadPage(search);
      if (visit !== latest) return;
      commit?.();
      setRoute({ ...loaded, visit, arrivedBy });
    }
    const back = () => void open(location.search, 'history');
    const click = (event: MouseEvent) => {
      // Skip links. Following the fragment would count as a navigation and remount the page.
      if (event.target instanceof Element && event.target.closest('a[href^="#"]')) {
        event.preventDefault();
        document.querySelector<HTMLElement>('main')?.focus();
        return;
      }
      const link = linkTarget(event);
      if (!link) return;
      event.preventDefault();
      const { href, search } = link;
      if (link.ariaCurrent === 'page' && href === location.href) {
        // Already here, so keep the page's search and open rows, and drop any page still loading.
        latest++;
        return;
      }
      void open(search, 'link', () => { if (href !== location.href) history.pushState(null, '', href); });
    };
    addEventListener('popstate', back);
    document.addEventListener('click', click);
    return () => {
      removeEventListener('popstate', back);
      document.removeEventListener('click', click);
    };
  }, []);

  return <Page key={visit} />;
}
