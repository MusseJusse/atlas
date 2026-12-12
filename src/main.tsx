import { hydrate, render } from 'preact';
import './preact-lite';
import { App } from './App';
import { preloadPage } from './routes';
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
const canHydrate = initialPage === null && !location.search && defaultTheme && root.hasChildNodes();

void (preloadPage(initialPage, location.search) ?? Promise.resolve())
  .catch(() => {})
  .finally(() => {
    delete document.documentElement.dataset.routePending;
    if (canHydrate) hydrate(app, root);
    else {
      root.replaceChildren();
      render(app, root);
    }
  });
