import { Brand } from './Brand';
import { ThemeToggle } from './ThemeToggle';
import { preloadSection } from './routes';

type Section = 'benchmarks' | 'efficiency' | 'compare' | 'open-models' | 'changelog';

const sections = [
  { id: 'benchmarks', label: 'Benchmarks', href: '/' },
  { id: 'efficiency', label: 'Efficiency', href: '?page=efficiency' },
  { id: 'compare', label: 'Compare', href: '?page=compare' },
  { id: 'open-models', label: 'Open models', short: 'Open', href: '?page=open-models' },
  { id: 'changelog', label: 'Changelog', href: '?page=changelog' },
] as const satisfies readonly { id: Section; label: string; short?: string; href: string }[];

// Narrow phones show the short label; the full one stays the link's accessible name.
const linkText = (section: (typeof sections)[number]) =>
  'short' in section
    ? <><span className="nav-short">{section.short}</span><span className="nav-full">{section.label}</span></>
    : section.label;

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
            <button key={section.id} className="nav-link" aria-current="page" aria-label={section.label} onClick={onCurrent}>
              {linkText(section)}
            </button>
          ) : (
            <a
              key={section.id}
              href={section.href}
              className="nav-link"
              aria-current={section.id === current ? 'page' : undefined}
              aria-label={'short' in section ? section.label : undefined}
              onPointerEnter={section.id !== current ? () => preloadSection(section.href) : undefined}
              onFocus={section.id !== current ? () => preloadSection(section.href) : undefined}
              onTouchStart={section.id !== current ? () => preloadSection(section.href) : undefined}
            >
              {linkText(section)}
            </a>
          ),
        )}
      </nav>
      <ThemeToggle className="theme-btn" showTitle />
    </header>
  );
}
