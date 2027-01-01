import { useEffect, useState } from 'preact/hooks';
import { Moon, Sun } from './Icons';
import { pageLink, type PageId } from './pages';

const sections = [
  { id: 'benchmarks', label: 'Benchmarks', href: '/', className: 'nav-link' },
  { id: 'efficiency', label: 'Efficiency', href: '?page=efficiency', className: 'nav-link' },
  { id: 'compare', label: 'Compare', href: '?page=compare', className: 'nav-link' },
  { id: 'changelog', label: 'Changelog', href: '?page=changelog', className: 'nav-link nav-link-secondary' },
] as const satisfies readonly { id: PageId; label: string; href: string; className: string }[];

/** One header for every page, so navigation stays in the same place. */
export function SiteHeader({ current, onCurrent }: {
  current: PageId;
  /** Replaces the current page's link, for a page that resets itself without reloading. */
  onCurrent?: () => void;
}) {
  return (
    <header className="site-hd">
      <a href="/" aria-label="Atlas home" className="brand">
        <svg width="22" height="22" viewBox="0 0 26 26" fill="none" aria-hidden="true">
          <path d="M3 21V13M10 21V8M17 21V4M24 21V10" stroke="currentColor" strokeWidth="3.5" />
        </svg>
        <strong className="brand-name">Atlas</strong>
      </a>
      <nav aria-label="Sections" className="site-nav">
        {sections.map(({ id, label, href, className }) => (id === current && onCurrent
          ? <button key={id} className={className} aria-current="page" onClick={onCurrent}>{label}</button>
          : <a key={id} {...pageLink(href)} className={className} aria-current={id === current ? 'page' : undefined}>{label}</a>
        ))}
      </nav>
      <ThemeToggle />
    </header>
  );
}

/** index.html applies the saved theme before first paint. */
function ThemeToggle() {
  const [theme, setTheme] = useState(() => (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));
  const other = theme === 'dark' ? 'light' : 'dark';
  const Glyph = theme === 'dark' ? Sun : Moon;
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    // Each browser bar colour, desktop and phone, has a data-light and a data-dark value.
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = meta.dataset[theme] ?? '';
    try {
      localStorage.setItem('benchmark-theme', theme);
    } catch {
      /* The theme still works when storage is unavailable. */
    }
  }, [theme]);
  return (
    <button className="theme-btn" aria-label={`Switch to ${other} mode`} title={`Switch to ${other} mode`} onClick={() => setTheme(other)}>
      <Glyph size={16} aria-hidden="true" />
    </button>
  );
}
