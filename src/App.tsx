import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import './preact-lite';
import { LoadFailed } from './LoadFailed';
import { markNavigation } from './usePage';
import { getLoadedPage, preloadPage } from './routes';

function currentPage() {
  return typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('page');
}

export function App() {
  const [page, setPage] = useState(currentPage);
  const [, setRouteTick] = useState(0);
  const [failed, setFailed] = useState(false);
  // The page on screen. During a pending Back/Forward the URL already names the next page.
  const pageRef = useRef(page);
  pageRef.current = page;
  const pendingScrollTopRef = useRef(false);

  // Reset scroll in the same commit frame as the new page so the previous page never flashes at y=0.
  useLayoutEffect(() => {
    if (!pendingScrollTopRef.current) return;
    pendingScrollTopRef.current = false;
    window.scrollTo(0, 0);
  }, [page]);

  useEffect(() => {
    setFailed(false);
    if (getLoadedPage(page)) return;
    let active = true;
    void preloadPage(page, location.search)?.then(
      () => { if (active) setRouteTick((t) => t + 1); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [page]);

  useLayoutEffect(() => {
    let navigation = 0;
    const whenLoaded = (next: string | null, search: string, commit: () => void) => {
      const id = ++navigation;
      const run = () => {
        if (id === navigation) commit();
      };
      const loading = preloadPage(next, search);
      if (loading) void loading.catch(() => {}).finally(run);
      else run();
    };
    const pop = () => whenLoaded(currentPage(), location.search, () => setPage(currentPage()));
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest('a') : null;
      if (!target || target.target || target.hasAttribute('download')) return;
      const href = target.getAttribute('href');
      if (href !== '/' && href !== '?page=efficiency' && href !== '?page=compare' && href !== '?page=changelog') return;
      event.preventDefault();
      const url = target.href;
      const parsed = new URL(url);
      const nextPage = parsed.searchParams.get('page');
      whenLoaded(nextPage, parsed.search, () => {
        const samePage = pageRef.current === nextPage;
        if (url === location.href) {
          if (samePage) return;
          markNavigation();
          setPage(nextPage);
          return;
        }
        history.pushState(null, '', url);
        if (samePage) {
          window.dispatchEvent(new PopStateEvent('popstate'));
          window.scrollTo(0, 0);
        } else {
          markNavigation();
          pendingScrollTopRef.current = true;
          setPage(nextPage);
        }
      });
    };
    window.addEventListener('popstate', pop);
    document.addEventListener('click', click);
    return () => {
      window.removeEventListener('popstate', pop);
      document.removeEventListener('click', click);
    };
  }, []);

  const LoadedPage = getLoadedPage(page);
  if (LoadedPage) return <LoadedPage />;
  if (failed) return <LoadFailed />;
  return (
    <p className="route-loading" role="status">
      Loading {page ?? 'benchmarks'}…
    </p>
  );
}
