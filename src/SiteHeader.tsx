import { Brand } from './Brand';
import { ThemeToggle } from './ThemeToggle';
import { preloadSection } from './routes';

type Section = 'benchmarks' | 'efficiency' | 'compare' | 'vibes' | 'changelog';

const sections = [
  { id: 'benchmarks', label: 'Benchmarks', href: '/' },
  { id: 'efficiency', label: 'Efficiency', href: '?page=efficiency' },
  { id: 'compare', label: 'Compare', href: '?page=compare' },
  { id: 'vibes', label: 'Vibes', href: '?page=vibes' },
  { id: 'changelog', label: 'Changelog', href: '?page=changelog' },
] as const satisfies readonly { id: Section; label: string; href: string }[];

/** One header for every page, so navigation stays in the same place. */
export function SiteHeader({
  current,
  onCurrent,
}: {
  current: Section;
  /** Replaces the current section's link, for pages that reset themselves without reloading. */
  onCurrent?: () => void;
}) {
  return (
    <header className="site-hd">
      <Brand />
      <nav aria-label="Sections" className="site-nav">
        {sections.map((section) =>
          section.id === current && onCurrent ? (
            <button key={section.id} className="nav-link" aria-current="page" onClick={onCurrent}>
              {section.label}
            </button>
          ) : (
            <a
              key={section.id}
              href={section.href}
              className="nav-link"
              aria-current={section.id === current ? 'page' : undefined}
              onPointerEnter={section.id !== current ? () => preloadSection(section.href) : undefined}
              onFocus={section.id !== current ? () => preloadSection(section.href) : undefined}
              onTouchStart={section.id !== current ? () => preloadSection(section.href) : undefined}
            >
              {section.label}
            </a>
          ),
        )}
      </nav>
      <ThemeToggle className="theme-btn" showTitle />
    </header>
  );
}
