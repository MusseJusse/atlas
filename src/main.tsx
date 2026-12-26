import { hydrate, render } from 'preact';
import './preact-lite';
import { App } from './App';
import { views } from './chart-definitions';
import { LoadFailed } from './LoadFailed';
import { hasBenchmarkQueryParams, hasSavedBenchmarkPreferences, readSavedPreferences } from './preferences';
import { preloadPage } from './routes';
import { isCompactViewport, readView } from './view-preference';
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
const savedPreferences = hasBenchmarkQueryParams(location.search) ? undefined : readSavedPreferences();
const initialView = readView(location.search, isCompactViewport(), savedPreferences);
const hasSavedBenchmarks = savedPreferences ? hasSavedBenchmarkPreferences(savedPreferences) : false;
const canHydrate = !location.search && defaultTheme && !hasSavedBenchmarks && initialView === views[0].id && root.hasChildNodes();

function replaceRoot(content: typeof app) {
  delete document.documentElement.dataset.routePending;
  root!.replaceChildren();
  render(content, root!);
}

void (preloadPage(initialPage, location.search) ?? Promise.resolve()).then(
  () => {
    if (!canHydrate) return replaceRoot(app);
    delete document.documentElement.dataset.routePending;
    hydrate(app, root);
  },
  // Starting without the data would drop unknown models and plans from the URL, so keep the link as it is.
  () => replaceRoot(<LoadFailed />),
);
