import { Brand } from './Brand';
import { ThemeToggle } from './ThemeToggle';
import { preloadSection } from './routes';

type Section = 'benchmarks' | 'efficiency' | 'compare' | 'changelog';

const sections = [
  { id: 'benchmarks', label: 'Benchmarks', href: '/', secondary: false },
  { id: 'efficiency', label: 'Efficiency', href: '?page=efficiency', secondary: false },
  { id: 'compare', label: 'Compare', href: '?page=compare', secondary: false },
  { id: 'changelog', label: 'Changelog', href: '?page=changelog', secondary: true },
] as const satisfies readonly { id: Section; label: string; href: string; secondary: boolean }[];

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
        {sections.map((section) => {
          const className = section.secondary ? 'nav-link nav-link-secondary' : 'nav-link';
          return section.id === current && onCurrent ? (
            <button key={section.id} className={className} aria-current="page" onClick={onCurrent}>
              {section.label}
            </button>
          ) : (
            <a
              key={section.id}
              href={section.href}
              className={className}
              aria-current={section.id === current ? 'page' : undefined}
              onPointerEnter={() => preloadSection(section.href)}
              onFocus={() => preloadSection(section.href)}
              onTouchStart={() => preloadSection(section.href)}
            >
              {section.label}
            </a>
          );
        })}
      </nav>
      <ThemeToggle />
    </header>
  );
}
