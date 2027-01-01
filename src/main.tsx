import { hydrate, render } from 'preact';
import './preact-lite';
import { App } from './App';
import { loadPage } from './pages';
import './styles.css';

const root = document.getElementById('root')!;
const { dataset } = document.documentElement;

if (import.meta.env.PROD) {
  const analytics = Object.assign(document.createElement('script'), { defer: true, src: '/_vercel/insights/script.js' });
  Object.assign(analytics.dataset, { sdkn: '@vercel/analytics', sdkv: '2.0.1' });
  document.head.append(analytics);
}

const initial = await loadPage(location.search);
// The generated HTML holds the default light view. index.html marks every other start with routePending.
if (dataset.routePending || dataset.theme === 'dark' || !root.hasChildNodes()) {
  delete dataset.routePending;
  root.replaceChildren();
  render(<App initial={initial} />, root);
} else {
  hydrate(<App initial={initial} />, root);
}
