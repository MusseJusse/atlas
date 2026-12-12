import { hydrate, render } from 'preact';
import './preact-lite';
import { App } from './App';
import { preloadBenchmarkSearch, preloadPage } from './routes';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('The application root is missing.');

const app = <App />;

if (import.meta.env.PROD && !document.head.querySelector('script[src*="/_vercel/insights/script.js"]')) {
  const s = document.createElement('script');
  s.defer = true;
  s.src = '/_vercel/insights/script.js';
  s.dataset.sdkn = '@vercel/analytics';
  s.dataset.sdkv = '2.0.1';
  document.head.appendChild(s);
}

// The generated HTML contains the default light view. Other saved views render normally.
let defaultTheme = true;
try {
  defaultTheme = localStorage.getItem('benchmark-theme') !== 'dark';
} catch {
  /* Storage is optional. */
}

const initialPage = new URLSearchParams(location.search).get('page');
const initialPreload = preloadPage(initialPage) ?? (initialPage === null ? preloadBenchmarkSearch(location.search) : null);

if (initialPreload) {
  // Load the requested secondary route or deep-linked chart/data chunks before mounting
  // so it renders directly without flashing the prerendered default view.
  void initialPreload
    .catch(() => {})
    .finally(() => {
      // Remove prerendered Benchmarks markup before revealing #root so slow frames never flash the wrong shell.
      root.replaceChildren();
      delete document.documentElement.dataset.routePending;
      render(app, root);
    });
} else {
  delete document.documentElement.dataset.routePending;
  if (root.hasChildNodes() && !location.search && defaultTheme) hydrate(app, root);
  else {
    root.replaceChildren();
    render(app, root);
  }
}
