import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import { App } from './App';
import { preloadPage } from './routes';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('The application root is missing.');

const app = (
  <StrictMode>
    <App />
    <Analytics />
  </StrictMode>
);

// The generated HTML contains the default light view. Other saved views render normally.
let defaultTheme = true;
try {
  defaultTheme = localStorage.getItem('benchmark-theme') !== 'dark';
} catch {
  /* Storage is optional. */
}

const initialPage = new URLSearchParams(location.search).get('page');
const secondaryPreload = preloadPage(initialPage);

if (secondaryPreload) {
  // Load the requested secondary route chunk (8-34 KB) before mounting so it renders directly
  // without flashing the prerendered Benchmarks page or hitting React's 300ms Suspense fallback hold.
  void secondaryPreload
    .catch(() => {})
    .finally(() => {
      // Remove prerendered Benchmarks markup before revealing #root so slow frames never flash the wrong shell.
      root.replaceChildren();
      delete document.documentElement.dataset.routePending;
      createRoot(root).render(app);
    });
} else {
  delete document.documentElement.dataset.routePending;
  if (root.hasChildNodes() && !location.search && defaultTheme) hydrateRoot(root, app);
  else createRoot(root).render(app);
}
