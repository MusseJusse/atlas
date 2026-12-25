import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { CSSProperties } from 'react';
import { memo, useDeferredValue } from './preact-lite';
import { Check, ChevronDown, Search } from './Icons';
import { RotateCcw, X } from './IconsExtra';
import { defaults, type Settings } from './state';
import { efforts, families, type Family } from './models';
import { modelColor, shortName } from './model-presentation';
import { Logo } from './Logo';
import { browseFamilies, curatedSections, searchableFamilies, selectedOtherFamilies } from './sidebar-catalogue';
import { useMediaQuery } from './useMediaQuery';
import './sidebar.css';

const allFamilyIds = families.map((family) => family.family);

/** Closed, or open with focus on Done ('list') or in the search field ('search'). */
export type PickerOpen = false | 'list' | 'search';
const INITIAL_CATALOG_LIMIT = 40;
const CATALOG_STEP = 80;

const SidebarRow = memo(function SidebarRow({
  family,
  selected,
  dimmed,
  emphasized,
  onToggle,
  onHighlight,
}: {
  family: Family;
  selected: boolean;
  dimmed: boolean;
  emphasized: boolean;
  onToggle: (id: string) => void;
  onHighlight: (id: string | null) => void;
}) {
  return (
    <button
      className={`group flex min-h-8 short:min-h-7 w-full items-center gap-2.5 rounded-md px-1.5 text-left text-[13px] text-fg-2 [content-visibility:auto] [contain-intrinsic-size:auto_32px] hover:bg-hover hover:text-fg aria-pressed:font-[550] aria-pressed:text-fg mobile:min-h-11 mobile:text-[15px] ${emphasized ? 'font-[550]' : dimmed ? 'opacity-50 hover:opacity-100 focus-visible:opacity-100' : ''}`}
      aria-pressed={selected}
      onClick={() => onToggle(family.family)}
      onPointerEnter={(event) => { if (event.pointerType !== 'touch') onHighlight(family.family); }}
      onPointerLeave={(event) => { if (event.pointerType !== 'touch') onHighlight(null); }}
      title={`${family.model.name}, ${family.variants.length} ${family.variants.length === 1 ? 'configuration' : 'configurations'}`}
    >
      <Logo model={family.model} size={13} />
      <span className="flex-1 overflow-hidden text-ellipsis whitespace-nowrap">
        {shortName(family.model)}
      </span>
      {/* A filled model-colour check makes selection readable without relying on weight alone. */}
      <span
        aria-hidden="true"
        className="flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-control-border text-on-accent group-aria-pressed:border-transparent group-aria-pressed:bg-[var(--model-color)]"
        style={{ '--model-color': modelColor(family.model) } as CSSProperties}
      >
        <Check size={11} strokeWidth={3.25} className="hidden group-aria-pressed:block" />
      </span>
    </button>
  );
});

export const Sidebar = memo(function Sidebar({
  settings,
  update,
  open,
  setOpen,
  frontier,
  onHighlight,
}: {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  open: PickerOpen;
  setOpen: (open: PickerOpen) => void;
  frontier: Set<string>;
  onHighlight: (id: string | null) => void;
}) {
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const deferredSelected = useDeferredValue(settings.selected);
  const [browse, setBrowse] = useState(false);
  const [showOpen, setShowOpen] = useState(false);
  const [showOlder, setShowOlder] = useState(false);
  const [catalogLimit, setCatalogLimit] = useState(INITIAL_CATALOG_LIMIT);
  // Models turned off this visit. Other keeps listing them, so focus stays on the row and the change can be undone.
  const [turnedOff, setTurnedOff] = useState<string[]>([]);
  const phone = useMediaQuery('(max-width: 600px)');
  const input = useRef<HTMLInputElement>(null);
  const catalog = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const touchY = useRef(0);

  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      const typing =
        event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
        || event.target instanceof HTMLSelectElement || (event.target instanceof HTMLElement && event.target.isContentEditable);
      // A modal sheet such as chart settings owns the keyboard while it's open.
      const otherDialog = document.querySelector('dialog[open]') !== null;
      if (event.key === '/' && !typing && !otherDialog && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        if (open) input.current?.focus();
        else setOpen('search');
      }
      if (event.key === 'Escape' && open) {
        setOpen(false);
      }
      if (event.key === 'Tab' && open && panel.current) {
        const controls = [...panel.current.querySelectorAll<HTMLElement>('button,input,a')].filter(
          (element) => !element.hasAttribute('disabled'),
        );
        const first = controls[0];
        const last = controls.at(-1);
        // Clicking plain text in the panel leaves focus on the page, so that counts as either edge.
        const outside = !panel.current.contains(document.activeElement);
        if (event.shiftKey && (outside || document.activeElement === first)) {
          event.preventDefault();
          last?.focus();
        }
        if (!event.shiftKey && (outside || document.activeElement === last)) {
          event.preventDefault();
          first?.focus();
        }
      }
    }
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [open, setOpen]);
  const opened = open !== false;
  const startInSearch = open === 'search';
  // A layout effect, so focus moves to the picker's field before the sheet paints.
  useLayoutEffect(() => {
    if (!opened) return;
    // Focus returns where it was. From inside a menu, that's the menu's button, since the menu closes below.
    const previous = document.activeElement?.closest('details[open]')?.querySelector('summary') ?? document.activeElement;
    // Menus left open would otherwise stay open behind the picker.
    for (const menu of document.querySelectorAll('details[open]')) if (menu instanceof HTMLDetailsElement) menu.open = false;
    (startInSearch ? input.current : panel.current?.querySelector<HTMLElement>('.sheet-done'))?.focus({ preventScroll: true });
    // Fixed layers keep their height when the iOS keyboard opens, so pad the sheet by the hidden part.
    const viewport = window.visualViewport;
    const fitKeyboard = () => {
      if (viewport) panel.current?.style.setProperty('--keyboard', `${Math.max(0, innerHeight - viewport.height - viewport.offsetTop)}px`);
    };
    fitKeyboard();
    viewport?.addEventListener('resize', fitKeyboard);
    viewport?.addEventListener('scroll', fitKeyboard);
    // iOS needs the root locked as well as the body to stop the page scrolling behind the sheet.
    const roots = [document.documentElement, document.body];
    const overflows = roots.map((root) => root.style.overflow);
    for (const root of roots) root.style.overflow = 'hidden';
    return () => {
      viewport?.removeEventListener('resize', fitKeyboard);
      viewport?.removeEventListener('scroll', fitKeyboard);
      roots.forEach((root, index) => { root.style.overflow = overflows[index]!; });
      // Each visit starts fresh, so a finished search never hides the presets next time.
      setSearch('');
      setTurnedOff([]);
      onHighlight(null);
      // Chart points and bars are SVG, so restore focus to those too. A point whose model was just removed,
      // a trigger hidden by crossing the phone breakpoint, or a click that never focused anything (Safari)
      // falls back to whichever picker button is showing.
      // The phone search button parks focus on a hidden field to raise the keyboard, so that one never counts.
      const restorable = (previous instanceof HTMLElement || previous instanceof SVGElement) && previous !== document.body
        && previous.checkVisibility() && !previous.hasAttribute('aria-hidden');
      const trigger = [...document.querySelectorAll<HTMLElement>('[aria-controls="model-filters"]')].find((element) => element.checkVisibility());
      (restorable ? previous : trigger)?.focus();
    };
    // Only opening and closing move focus, so how it opened is read once and left out of the dependencies.
  }, [opened, onHighlight]);

  const selectedSet = useMemo(() => new Set(settings.selected), [settings.selected]);
  const listedOthers = useMemo(() => new Set([...deferredSelected, ...turnedOff]), [deferredSelected, turnedOff]);
  const selectedRef = useRef(settings.selected);
  selectedRef.current = settings.selected;
  const selectedSetRef = useRef(selectedSet);
  selectedSetRef.current = selectedSet;

  const toggle = useMemo(
    () => (id: string) => {
      const current = selectedRef.current;
      const selected = selectedSetRef.current.has(id);
      if (selected) setTurnedOff((ids) => [...ids, id]);
      update({
        selected: selected
          ? current.filter((other) => other !== id)
          : [...current, id],
      });
    },
    [update],
  );

  function toggleGroup(ids: string[]) {
    const all = ids.every((id) => selectedSet.has(id));
    if (all) {
      const removing = new Set(ids);
      setTurnedOff((current) => [...current, ...ids]);
      update({ selected: settings.selected.filter((id) => !removing.has(id)) });
    } else {
      update({ selected: [...new Set([...settings.selected, ...ids])] });
    }
  }

  const query = deferredSearch.trim().toLowerCase();
  const searching = phone && query !== '';
  const sections = useMemo(() => {
    if (!open) return [];
    if (query) {
      const items: Family[] = [];
      for (let i = 0; i < searchableFamilies.length; i++) {
        const entry = searchableFamilies[i]!;
        if (entry.searchText.includes(query)) items.push(entry.family);
      }
      return [{ name: 'Results', items }];
    }
    const selectedOthers = selectedOtherFamilies(listedOthers);
    return [
      ...curatedSections,
      ...(browse || selectedOthers.length > 0
        ? [
            {
              name: 'Other',
              items: browse
                ? browseFamilies(listedOthers, showOpen, showOlder)
                : selectedOthers,
            },
          ]
        : []),
    ];
  }, [open, query, listedOthers, browse, showOpen, showOlder]);

  const hasMoreRows = useMemo(
    () => sections.some((section) => (section.name === 'Other' || section.name === 'Results') && section.items.length > catalogLimit),
    [sections, catalogLimit],
  );

  useEffect(() => {
    setCatalogLimit(INITIAL_CATALOG_LIMIT);
  }, [open, query, browse, showOpen, showOlder]);
  // New results and each visit start at the top. Phones scroll the whole sheet, desktop scrolls the list.
  useLayoutEffect(() => {
    panel.current?.scrollTo(0, 0);
    catalog.current?.scrollTo(0, 0);
  }, [opened, query]);

  useEffect(() => {
    if (!open || !hasMoreRows || typeof IntersectionObserver === 'undefined') return;
    const target = sentinelRef.current;
    if (!target) return;
    // Desktop scrolls inside .model-catalog; phones make .model-catalog overflow-visible and scroll the dialog panel.
    const scrollRoot = phone ? panel.current : catalog.current;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setCatalogLimit((current) => current + CATALOG_STEP);
        }
      },
      { root: scrollRoot, rootMargin: '400px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  // Sections are a dependency, since a new list such as search results replacing Other mounts a new sentinel.
  }, [open, sections, hasMoreRows, catalogLimit, phone]);

  const isDefaultSelected =
    settings.selected.length === defaults.selected.length &&
    defaults.selected.every((id) => selectedSet.has(id));
  const excludedSet = useMemo(() => new Set(settings.excluded), [settings.excluded]);

  return (
    <>
      {/* The chart stays visible beside the desktop drawer. This transparent layer takes the click that closes the
          picker, so the same click can't also pin a point or flip a control underneath. */}
      {open && <div aria-hidden="true" className="fixed inset-0 z-[29]" onClick={() => setOpen(false)} />}
      <aside
        id="model-filters"
        // A drawer over the chart on desktop, so selection changes show as you make them. Phones get a full-screen sheet,
        // which fades in rather than slides, so its search field is on screen when it takes focus and the keyboard rises.
        className={`fixed inset-y-0 right-0 z-30 h-dvh w-[340px] flex-col gap-4 short:gap-3 overflow-hidden bg-bg pr-[var(--drawer-pr)] pl-5 pb-4 [--drawer-pr:max(20px,env(safe-area-inset-right))] shadow-[var(--shadow-pop)] [scrollbar-width:thin] [scrollbar-color:var(--line-2)_var(--bg)] [&>:not(.model-catalog)]:shrink-0 phone:left-0 phone:h-auto phone:w-auto phone:overflow-auto phone:bg-panel phone:overscroll-contain phone:pl-4 phone:shadow-none phone:[--drawer-pr:16px] phone:pb-[calc(24px+var(--keyboard,0px)+env(safe-area-inset-bottom))] phone:motion-safe:animate-[fade-in_160ms_ease-out] ${open ? 'flex' : 'hidden'}`}
        ref={panel}
        aria-label="Model filters"
        role="dialog"
        aria-modal
      >
        {/* The title row and search stay pinned while the list scrolls under them. */}
        <div className="sticky top-0 z-[1] -mr-[var(--drawer-pr)] -ml-5 flex flex-col gap-4 bg-bg pr-[var(--drawer-pr)] pl-5 short:gap-3 phone:-ml-4 phone:gap-3 phone:bg-panel phone:pl-4 phone:pb-1">
          <div className="-mr-[var(--drawer-pr)] -ml-5 flex h-[var(--header-height)] items-center gap-2 border-b border-line pr-[var(--drawer-pr)] pl-5 phone:-ml-4 phone:pl-4">
            <h2 className="flex-1 text-[18px] font-[650] tracking-[-0.3px] mobile:text-[18px]">
              Models{' '}
              <span className="ml-1 text-[12px] font-normal tracking-normal text-fg-3 tabular-nums">
                {settings.selected.length} selected
              </span>
            </h2>
            {open && (
              <>
                <button
                  className="flex size-8 items-center justify-center rounded-md text-fg-2 hover:bg-hover hover:text-accent mobile:size-10 phone:size-11"
                  aria-label="Reset filters and settings"
                  title="Reset filters and settings"
                  onClick={() => {
                    update(defaults);
                    setSearch('');
                  }}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                </button>
                <button
                  className="sheet-done inline-flex h-9 items-center justify-center -mr-2.5 rounded-md px-2.5 text-[14px] font-[550] text-accent hover:bg-hover mobile:h-10 mobile:text-[15px] phone:h-11"
                  onClick={() => setOpen(false)}
                >
                  Done
                </button>
              </>
            )}
          </div>
          {open && (
            // The clear button sits beside the label, not inside it, since a label may only hold its own control.
            <div className="flex h-10 items-center rounded-lg border border-line-2 bg-panel text-fg-2 hover:border-fg-3 focus-within:border-accent focus-within:ring-1 focus-within:ring-inset focus-within:ring-accent mobile:h-11 phone:border-transparent phone:bg-surface">
              <label className="flex h-full min-w-0 flex-1 items-center gap-2 pl-3">
                <Search size={14} aria-hidden="true" />
                <input
                  className="h-full min-w-0 flex-1 appearance-none border-0 bg-transparent text-[13px] text-fg focus-visible:outline-none placeholder:text-fg-2 mobile:text-[16px] [&::-webkit-search-cancel-button]:hidden"
                  ref={input}
                  type="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  // On phones Enter only puts the keyboard away, since every match is already listed.
                  onKeyDown={(event) => { if (phone && event.key === 'Enter') event.currentTarget.blur(); }}
                  placeholder="Search models"
                  aria-label="Search models"
                />
              </label>
              {search ? (
                <button
                  className="flex size-10 shrink-0 items-center justify-center rounded-md text-fg-3 hover:text-fg mobile:size-11"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearch('');
                    input.current?.focus();
                  }}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              ) : (
                <kbd className="mr-3 flex size-5 items-center justify-center rounded-[4px] border border-line font-sans text-[11px] text-fg-3 mobile:hidden">/</kbd>
              )}
            </div>
          )}
        </div>
        {/* Defer mounting the catalog and controls until the drawer opens, avoiding hundreds of hidden DOM nodes. */}
        {open && (
          <>
            {!searching && <div
              role="group"
              aria-label="Model selection"
              className="flex gap-0.5 rounded-lg bg-track p-0.5"
            >
              <button
                className="min-h-8 flex-1 rounded-md text-[12px] font-[500] text-fg-2 hover:text-fg aria-pressed:bg-thumb aria-pressed:text-accent aria-pressed:shadow-[var(--shadow-raised)] mobile:min-h-11 mobile:text-[13px]"
                aria-pressed={isDefaultSelected}
                onClick={() => update({ selected: defaults.selected })}
              >
                Default
              </button>
              <button
                className="min-h-8 flex-1 rounded-md text-[12px] font-[500] text-fg-2 hover:text-fg aria-pressed:bg-thumb aria-pressed:text-accent aria-pressed:shadow-[var(--shadow-raised)] mobile:min-h-11 mobile:text-[13px]"
                aria-pressed={settings.selected.length === families.length}
                onClick={() => update({ selected: allFamilyIds })}
              >
                All
              </button>
              <button
                className="min-h-8 flex-1 rounded-md text-[12px] font-[500] text-fg-2 hover:text-fg aria-pressed:bg-thumb aria-pressed:text-accent aria-pressed:shadow-[var(--shadow-raised)] mobile:min-h-11 mobile:text-[13px]"
                aria-pressed={settings.selected.length === 0}
                onClick={() => update({ selected: [] })}
              >
                Clear
              </button>
            </div>}
            <div ref={catalog}
              className="model-catalog scroll-fade min-h-0 flex-1 overflow-y-auto py-1 pr-1 [--fade-surface:var(--bg)] phone:flex-none phone:overflow-visible phone:[--fade-surface:var(--panel)]"
              // Dragging the results puts the keyboard away, as native search lists do. A shaky tap doesn't.
              onTouchStart={(event) => { touchY.current = event.touches[0]?.clientY ?? 0; }}
              onTouchMove={(event) => {
                const moved = Math.abs((event.touches[0]?.clientY ?? 0) - touchY.current) > 10;
                if (moved && document.activeElement === input.current) input.current?.blur();
              }}>
              {sections.map((section) => (
                <div className="mb-4 last:mb-0 mobile:scroll-mt-[calc(var(--header-height)+64px)]" key={section.name} data-section={section.name}>
                  <div className="mb-1 flex items-baseline gap-2.5 mobile:mb-0 mobile:items-center">
                    <h3 className="flex-1 text-[13px] font-[600] mobile:text-[15px]">{section.name}</h3>
                    {section.name !== 'Frontier' && section.items.length > 0 && (
                      <button
                        className="-my-1 min-h-6 min-w-6 text-right text-[12px] text-fg-3 hover:text-accent mobile:my-0 mobile:min-h-11 mobile:min-w-11 mobile:text-[14px]"
                        onClick={() => toggleGroup(section.items.map((family) => family.family))}
                        aria-label={`Toggle all ${section.name.toLowerCase()} models`}
                      >
                        All
                      </button>
                    )}
                  </div>
                  {(section.name === 'Other' || section.name === 'Results' ? section.items.slice(0, catalogLimit) : section.items).map((family) => {
                    const selected = selectedSet.has(family.family);
                    const onFrontier = settings.frontier && selected;
                    return (
                      <SidebarRow
                        key={family.family}
                        family={family}
                        selected={selected}
                        emphasized={onFrontier && frontier.has(family.family)}
                        dimmed={onFrontier && !frontier.has(family.family)}
                        onToggle={toggle}
                        onHighlight={onHighlight}
                      />
                    );
                  })}
                  {(section.name === 'Other' || section.name === 'Results') && section.items.length > catalogLimit && (
                    <div ref={sentinelRef} className="py-1 text-center text-[11px] text-fg-3" aria-hidden="true">
                      Showing {catalogLimit} of {section.items.length}…
                    </div>
                  )}
                  {section.items.length === 0 && (
                    <p className="m-0 text-[12px] text-fg-2">No models match. Try another model or lab name.</p>
                  )}
                </div>
              ))}
            </div>
            {/* While searching on a phone, the results get the space above the keyboard. */}
            {!searching && <>
            <div>
              <h3 className="text-[13px] font-[600] mobile:text-[15px]">Reasoning</h3>
              <div className="mt-2 grid grid-cols-3 gap-1">
                {efforts.map((effort) => (
                  <button
                    className="min-h-8 rounded-md border border-dashed border-line-2 px-2 text-[12px] text-fg-3 hover:bg-hover hover:text-fg aria-pressed:border-solid aria-pressed:border-transparent aria-pressed:bg-accent-soft aria-pressed:font-[550] aria-pressed:text-accent mobile:min-h-11 mobile:px-3 mobile:text-[14px]"
                    key={effort}
                    aria-pressed={!excludedSet.has(effort)}
                    onClick={() =>
                      update({
                        excluded: excludedSet.has(effort)
                          ? settings.excluded.filter((value) => value !== effort)
                          : [...settings.excluded, effort],
                      })
                    }
                  >
                    {effort}
                  </button>
                ))}
              </div>
            </div>
            {/* A search already covers every model. */}
            {!query && <div className="flex flex-col gap-2.5 border-t border-line pt-3.5">
              <button
                className="inline-flex min-h-10 items-center gap-1.5 self-start text-left text-[13px] font-[550] text-accent hover:underline mobile:min-h-11 mobile:text-[14px]"
                aria-expanded={browse}
                onClick={() => {
                  setBrowse(!browse);
                  // Bring the newly listed models into view instead of appending them below the fold.
                  if (!browse) requestAnimationFrame(() => catalog.current?.querySelector('[data-section="Other"]')?.scrollIntoView({
                    block: 'start',
                    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
                  }));
                }}
              >
                {browse ? 'Show fewer models' : 'Show more models'}
                <ChevronDown size={14} aria-hidden="true" className={browse ? 'rotate-180' : undefined} />
              </button>
              {browse && (
                <div className="flex gap-2">
                  <button
                    className="min-h-8 rounded-md border border-dashed border-line-2 px-2.5 text-[12px] text-fg-3 hover:bg-hover hover:text-fg aria-pressed:border-solid aria-pressed:border-transparent aria-pressed:bg-accent-soft aria-pressed:font-[550] aria-pressed:text-accent mobile:min-h-11 mobile:px-3 mobile:text-[14px]"
                    aria-pressed={showOpen}
                    onClick={() => setShowOpen(!showOpen)}
                  >
                    Open weights
                  </button>
                  <button
                    className="min-h-8 rounded-md border border-dashed border-line-2 px-2.5 text-[12px] text-fg-3 hover:bg-hover hover:text-fg aria-pressed:border-solid aria-pressed:border-transparent aria-pressed:bg-accent-soft aria-pressed:font-[550] aria-pressed:text-accent mobile:min-h-11 mobile:px-3 mobile:text-[14px]"
                    aria-pressed={showOlder}
                    onClick={() => setShowOlder(!showOlder)}
                  >
                    Older models
                  </button>
                </div>
              )}
            </div>}
            </>}
          </>
        )}
      </aside>
    </>
  );
});
