import { ChevronDown, Link2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMediaQuery } from './useMediaQuery';
import { Brand } from './Brand';
import { ThemeToggle } from './ThemeToggle';
import { preloadSection } from './routes';

type Section = 'benchmarks' | 'efficiency' | 'vibes' | 'changelog';

const sections = [
  { id: 'benchmarks', label: 'Benchmarks', href: '/' },
  { id: 'efficiency', label: 'Efficiency', href: '?page=efficiency' },
  { id: 'vibes', label: 'Vibes', href: '?page=vibes' },
  { id: 'changelog', label: 'Changelog', href: '?page=changelog' },
] as const satisfies readonly { id: Section; label: string; href: string }[];

const item = 'flex items-center text-[14px] font-medium text-fg-2 hover:text-accent aria-[current=page]:font-bold aria-[current=page]:text-fg phone:min-h-11 phone:w-full phone:px-3';

function ShareLink() {
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 2400);
    return () => window.clearTimeout(timer);
  }, [message]);

  async function share() {
    try {
      if (navigator.share) {
        await navigator.share({ url: location.href, title: document.title });
        return;
      }
      await navigator.clipboard.writeText(location.href);
      setMessage('Link copied');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setMessage('Copy the link from the address bar');
    }
  }

  return (
    <div className="relative">
      <button onClick={share} aria-label="Share this view" className="flex h-9 items-center justify-center gap-2 rounded-full border border-line-2 px-4 text-[13px] font-semibold hover:bg-hover phone:size-11 phone:border-0 phone:px-0">
        <Link2 size={17} aria-hidden="true" />
        <span className="mobile:hidden">Share</span>
      </button>
      <span role="status" className="absolute top-full right-0 z-10 mt-1 w-max rounded-lg bg-panel px-3 py-2 text-sm shadow-[var(--shadow-pop)] empty:hidden">{message}</span>
    </div>
  );
}

/** One header for every page, so navigation stays in the same place. */
export function SiteHeader({
  current,
  onCurrent,
}: {
  current: Section;
  /** Replaces the current section's link, for pages that reset themselves without reloading. */
  onCurrent?: () => void;
}) {
  const phone = useMediaQuery('(max-width: 600px)');
  return (
    <header className="flex h-[var(--header-height)] items-center gap-12 border-b border-line bg-panel px-[var(--gutter)] compact:gap-8 mobile:sticky mobile:top-0 mobile:z-[8] mobile:gap-4 phone:gap-3 narrow:gap-2">
      <Brand />
      {phone && (
        <button className="flex min-h-11 items-center gap-1 text-[14px] font-semibold" popoverTarget="sections">
          {sections.find((section) => section.id === current)?.label}
          <ChevronDown size={15} aria-hidden="true" />
        </button>
      )}
      <nav
        aria-label="Sections"
        id="sections"
        popover={phone ? 'auto' : undefined}
        onClick={(event) => { if (phone) event.currentTarget.hidePopover(); }}
        className="h-full items-stretch gap-8 mobile:gap-4 min-[601px]:flex phone:[&:not([popover])]:hidden phone:inset-auto phone:top-[var(--header-height)] phone:left-3 phone:m-0 phone:h-auto phone:w-52 phone:rounded-xl phone:border-0 phone:bg-panel phone:p-2 phone:shadow-[var(--shadow-pop)]"
      >
        {sections.map((section) =>
          section.id === current && onCurrent ? (
            <button key={section.id} className={item} aria-current="page" onClick={onCurrent}>
              {section.label}
            </button>
          ) : (
            <a
              key={section.id}
              href={section.href}
              className={item}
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
      <div className="ml-auto flex items-center gap-3 mobile:gap-0 phone:-mr-2">
        <ThemeToggle className="flex size-11 items-center justify-center rounded-full text-fg hover:bg-hover" showTitle />
        <ShareLink />
      </div>
    </header>
  );
}
