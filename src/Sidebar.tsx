import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { CSSProperties } from 'react';
import { memo } from './preact-lite';
import { Check, ChevronDown, Search } from './Icons';
import { RotateCcw, X } from './IconsExtra';
import { defaults, type Settings } from './state';
import { efforts, families, type Family } from './models';
import { modelColor } from './model-presentation';
import { metrics, shortName, type Metric } from './formatModel';
import { Logo } from './Logo';
import {
  browseFamilies,
  curatedSections,
  familyPreview,
  labFamilies,
  providerFilters,
  searchFamilies,
  selectedFamilies,
  selectedOtherFamilies,
  type FamilyPreview,
} from './sidebar-catalogue';
import { pricingStore, taskCostLabel } from './pricing-store';
import { useLateStore } from './lazy';
import { useMediaQuery } from './useMediaQuery';
import { useScrollEdges } from './useScrollEdges';
import './sidebar.css';

const allFamilyIds = families.map((family) => family.family);

/** Closed, or open with focus on Done ('list') or in the search field ('search'). */
export type PickerOpen = false | 'list' | 'search';
const INITIAL_CATALOG_LIMIT = 40;
const CATALOG_STEP = 80;
/** Dashed toggle that fills when pressed. Callers set the padding above 900px. */
const chip = 'min-h-8 rounded-md border border-dashed border-line-2 text-[12px] text-fg-3 hover:bg-hover hover:text-fg aria-pressed:border-solid aria-pressed:border-transparent aria-pressed:bg-accent-soft aria-pressed:font-[550] aria-pressed:text-accent mobile:min-h-11 mobile:px-3 mobile:text-[14px]';
/** Lightweight pill toggle for quick Selected / provider filters. */
const filterChip = 'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-line bg-panel px-2.5 text-[12px] font-[500] whitespace-nowrap text-fg-2 hover:border-line-2 hover:bg-hover hover:text-fg aria-pressed:border-transparent aria-pressed:bg-accent-soft aria-pressed:font-[550] aria-pressed:text-accent mobile:h-9 mobile:px-3 mobile:text-[13px] phone:bg-surface';

function previewDescription(family: Family, preview: FamilyPreview | null) {
  const parts = [`${family.variants.length} ${family.variants.length === 1 ? 'configuration' : 'configurations'}`];
  if (preview?.score) parts.push(`Score ${preview.score}`);
  if (preview?.value) {
    const label = preview.metric === 'cost' ? taskCostLabel(preview.model) : metrics[preview.metric].label;
    parts.push(`${label} ${preview.value}`);
  }
  return parts.join(' · ');
}

const SidebarRow = memo(function SidebarRow({
  family,
  selected,
  dimmed,
  preview,
  onToggle,
  onHighlight,
}: {
  family: Family;
  selected: boolean;
  dimmed: boolean;
  preview: FamilyPreview | null;
  onToggle: (id: string) => void;
  onHighlight: (id: string | null) => void;
}) {
  const details = previewDescription(family, preview);
  return (
    <button
      className={`group flex min-h-8 short:min-h-7 w-full items-center gap-2 rounded-md px-1.5 text-left text-[13px] text-fg-2 [content-visibility:auto] [contain-intrinsic-size:auto_32px] hover:bg-hover hover:text-fg aria-pressed:font-[550] aria-pressed:text-fg mobile:min-h-11 mobile:text-[14px] phone:gap-1.5 phone:text-[13.5px] ${dimmed ? 'opacity-50 hover:opacity-100 focus-visible:opacity-100' : ''}`}
      aria-pressed={selected}
      aria-description={details}
      onClick={() => onToggle(family.family)}
      onPointerEnter={(event) => { if (event.pointerType !== 'touch') onHighlight(family.family); }}
      onPointerLeave={(event) => { if (event.pointerType !== 'touch') onHighlight(null); }}
      title={`${family.model.name}, ${details}`}
    >
      <Logo model={family.model} size={15} />
      <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap">
        {shortName(family.model)}
      </span>
      {preview && (
        <span
          aria-hidden="true"
          data-picker-preview=""
          className="flex shrink-0 items-baseline justify-end gap-1.5 text-[11.5px] font-normal tabular-nums whitespace-nowrap mobile:text-[12px] phone:gap-1"
        >
          {preview.score && (
            <span className="min-w-[2.1rem] text-right font-[550] text-fg-2 group-aria-pressed:text-fg phone:min-w-[1.95rem]">
              {preview.score}
            </span>
          )}
          {preview.value && (
            <span className="min-w-[3rem] text-right text-fg-3 phone:min-w-[2.8rem]">
              {preview.value}
            </span>
          )}
        </span>
      )}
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
  metric = 'cost',
  subscription = false,
  onHighlight,
}: {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  open: PickerOpen;
  setOpen: (open: PickerOpen) => void;
  frontier: Set<string> | null;
  metric?: Metric;
  subscription?: boolean;
  onHighlight: (id: string | null) => void;
}) {
  const [search, setSearch] = useState('');
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [selectedLab, setSelectedLab] = useState<string | null>(null);
  const [browse, setBrowse] = useState(false);
  const [showOpen, setShowOpen] = useState(false);
  const [showOlder, setShowOlder] = useState(false);
  const [catalogLimit, setCatalogLimit] = useState(INITIAL_CATALOG_LIMIT);
  // Models turned off this visit. Other and Selected keep listing them, so focus stays on the row and the change can be undone.
  const [turnedOff, setTurnedOff] = useState<string[]>([]);
  const subscriptions = useLateStore(pricingStore);
  const phone = useMediaQuery('(max-width: 600px)');
  const [filterEdges, updateFilterEdges, filterRailRef] = useScrollEdges();
  const input = useRef<HTMLInputElement>(null);
  const catalog = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const touchY = useRef(0);

  // Benchmarks handles `/` while the picker is closed.
  useEffect(() => {
    if (!open) return;
    function keyboard(event: KeyboardEvent) {
      if (event.key === '/' && event.target !== input.current && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        input.current?.focus();
      }
      if (event.key === 'Escape') {
        setOpen(false);
      }
      if (event.key === 'Tab' && panel.current) {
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
    for (const root of roots) root.style.overflow = 'hidden';
    return () => {
      viewport?.removeEventListener('resize', fitKeyboard);
      viewport?.removeEventListener('scroll', fitKeyboard);
      for (const root of roots) root.style.overflow = '';
      // Each visit starts fresh, so a finished search or filter never hides the presets next time.
      setSearch('');
      setSelectedOnly(false);
      setSelectedLab(null);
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
  const listedOthers = useMemo(() => new Set([...settings.selected, ...turnedOff]), [settings.selected, turnedOff]);
  const selectedRef = useRef(settings.selected);
  selectedRef.current = settings.selected;

  const toggle = useCallback(
    (id: string) => {
      const current = selectedRef.current;
      const selected = current.includes(id);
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

  const query = search.trim().toLowerCase();
  const searching = phone && query !== '';
  const filtered = Boolean(query || selectedOnly || selectedLab);
  const sections = useMemo(() => {
    if (!open) return [];
    if (filtered) {
      let items = query
        ? searchFamilies(query)
        : selectedLab
          ? labFamilies(selectedLab)
          : selectedFamilies(listedOthers);
      if (query && selectedLab) items = items.filter((family) => family.model.lab === selectedLab);
      if (selectedOnly) items = items.filter((family) => listedOthers.has(family.family));
      const labLabel = selectedLab ? providerFilters.find((item) => item.lab === selectedLab)?.labName ?? selectedLab : null;
      const name = query
        ? 'Results'
        : selectedOnly && labLabel
          ? `Selected · ${labLabel}`
          : selectedOnly
            ? 'Selected'
            : labLabel!;
      return [{ name, items }];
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
  }, [open, filtered, query, selectedOnly, selectedLab, listedOthers, browse, showOpen, showOlder]);

  const previews = useMemo(() => {
    if (!open) return new Map<string, FamilyPreview | null>();
    const map = new Map<string, FamilyPreview | null>();
    for (const section of sections) {
      for (const family of section.items.slice(0, catalogLimit)) {
        if (!map.has(family.family)) {
          map.set(family.family, familyPreview(family, metric, settings, subscription));
        }
      }
    }
    return map;
  }, [
    open,
    sections,
    catalogLimit,
    metric,
    subscription,
    settings.excluded,
    settings.pricingMode,
    settings.subscriptionPlans,
    settings.countResets,
    subscriptions,
  ]);

  // Curated sections are always shorter than the limit, so only Other, provider, and Results lists load in steps.
  const hasMoreRows = sections.some((section) => section.items.length > catalogLimit);

  useEffect(() => {
    setCatalogLimit(INITIAL_CATALOG_LIMIT);
  }, [open, query, selectedOnly, selectedLab, browse, showOpen, showOlder]);
  // New results and each visit start at the top. Phones scroll the whole sheet, desktop scrolls the list.
  useLayoutEffect(() => {
    panel.current?.scrollTo(0, 0);
    catalog.current?.scrollTo(0, 0);
  }, [opened, query, selectedOnly, selectedLab]);

  useEffect(() => {
    if (!open || !hasMoreRows) return;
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
  const presets = [
    { label: 'Default', selected: defaults.selected, pressed: isDefaultSelected },
    { label: 'All', selected: allFamilyIds, pressed: settings.selected.length === families.length },
    { label: 'Clear', selected: [], pressed: settings.selected.length === 0 },
  ];

  const filterMask =
    filterEdges.start && filterEdges.end
      ? 'linear-gradient(to right, transparent, #000 18px, #000 calc(100% - 18px), transparent)'
      : filterEdges.end
        ? 'linear-gradient(to right, #000 calc(100% - 18px), transparent)'
        : filterEdges.start
          ? 'linear-gradient(to right, transparent, #000 18px)'
          : undefined;

  return (
    <>
      {/* The chart stays visible beside the desktop drawer. This transparent layer takes the click that closes the
          picker, so the same click can't also pin a point or flip a control underneath. */}
      {open && <div aria-hidden="true" className="fixed inset-0 z-[29]" onClick={() => setOpen(false)} />}
      <aside
        id="model-filters"
        // A drawer over the chart on desktop, so selection changes show as you make them. Phones get a full-screen sheet,
        // which fades in rather than slides, so its search field is on screen when it takes focus and the keyboard rises.
        className={`fixed inset-y-0 right-0 z-30 h-dvh w-[368px] flex-col gap-3.5 short:gap-3 overflow-hidden bg-bg pr-[var(--drawer-pr)] pl-5 pb-4 [--drawer-pr:max(20px,env(safe-area-inset-right))] shadow-[var(--shadow-pop)] [scrollbar-width:thin] [scrollbar-color:var(--line-2)_var(--bg)] [&>:not(.model-catalog)]:shrink-0 phone:left-0 phone:h-auto phone:w-auto phone:overflow-auto phone:bg-panel phone:overscroll-contain phone:pl-4 phone:shadow-none phone:[--drawer-pr:16px] phone:pb-[calc(24px+var(--keyboard,0px)+env(safe-area-inset-bottom))] phone:motion-safe:animate-[fade-in_160ms_ease-out] ${open ? 'flex' : 'hidden'}`}
        ref={panel}
        aria-label="Model filters"
        role="dialog"
        aria-modal
      >
        {/* The title row, search, and quick filters stay pinned while the list scrolls under them. */}
        <div className="sticky top-0 z-[1] -mr-[var(--drawer-pr)] -ml-5 flex flex-col gap-3 bg-bg pr-[var(--drawer-pr)] pl-5 short:gap-2.5 phone:-ml-4 phone:gap-2.5 phone:bg-panel phone:pl-4 phone:pb-1">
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
                    setSelectedOnly(false);
                    setSelectedLab(null);
                    setTurnedOff([]);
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
            <>
              {/* The clear button sits beside the label, not inside it, since a label may only hold its own control. */}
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
              <div
                ref={filterRailRef}
                role="group"
                aria-label="Quick filters"
                className="flex min-w-0 items-center gap-1.5 overflow-x-auto overscroll-x-contain py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                style={filterMask ? { maskImage: filterMask, WebkitMaskImage: filterMask } : undefined}
                onScroll={(event) => updateFilterEdges(event.currentTarget)}
              >
                <button
                  className={filterChip}
                  aria-pressed={selectedOnly}
                  onClick={() => {
                    setTurnedOff([]);
                    setSelectedOnly((current) => !current);
                  }}
                >
                  Selected
                  <span className="text-[11px] opacity-80 tabular-nums">{settings.selected.length}</span>
                </button>
                <span aria-hidden="true" className="h-4 w-px shrink-0 bg-line" />
                {providerFilters.map(({ lab, labName }) => (
                  <button
                    key={lab}
                    className={filterChip}
                    aria-pressed={selectedLab === lab}
                    onClick={() => setSelectedLab((current) => (current === lab ? null : lab))}
                  >
                    {labName}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        {/* Defer mounting the catalog and controls until the drawer opens, avoiding hundreds of hidden DOM nodes. */}
        {open && (
          <>
            {!searching && <div
              role="group"
              aria-label="Model selection"
              className="seg-track"
            >
              {presets.map(({ label, selected, pressed }) => (
                <button
                  key={label}
                  className="seg-btn mobile:min-h-11 mobile:text-[13px]"
                  aria-pressed={pressed}
                  onClick={() => {
                    setTurnedOff([]);
                    update({ selected });
                  }}
                >
                  {label}
                </button>
              ))}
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
                <div className="mb-4 last:mb-0 mobile:scroll-mt-[calc(var(--header-height)+108px)]" key={section.name} data-section={section.name}>
                  <div className="mb-1 flex items-baseline gap-2.5 px-1.5 mobile:mb-0 mobile:items-center">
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
                  {section.items.slice(0, catalogLimit).map((family) => {
                    const selected = selectedSet.has(family.family);
                    const frontierPick = selected ? frontier : null;
                    return (
                      <SidebarRow
                        key={family.family}
                        family={family}
                        selected={selected}
                        dimmed={frontierPick?.has(family.family) === false}
                        preview={previews.get(family.family) ?? null}
                        onToggle={toggle}
                        onHighlight={onHighlight}
                      />
                    );
                  })}
                  {section.items.length > catalogLimit && (
                    <div ref={sentinelRef} className="py-1 text-center text-[11px] text-fg-3" aria-hidden="true">
                      Showing {catalogLimit} of {section.items.length}…
                    </div>
                  )}
                  {section.items.length === 0 && (
                    <div className="flex flex-col items-start gap-1.5 px-1.5 py-2 text-[12px] text-fg-2">
                      <p className="m-0">
                        {selectedOnly && !query && !selectedLab
                          ? 'No models are selected.'
                          : 'No models match. Try another search or clear filters.'}
                      </p>
                      {filtered && (
                        <button
                          className="min-h-8 text-[12px] font-[550] text-accent hover:underline mobile:min-h-11 mobile:text-[13px]"
                          onClick={() => {
                            setSearch('');
                            setSelectedOnly(false);
                            setSelectedLab(null);
                          }}
                        >
                          Clear filters
                        </button>
                      )}
                    </div>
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
                    className={`${chip} px-2`}
                    key={effort}
                    aria-pressed={!settings.excluded.includes(effort)}
                    onClick={() =>
                      update({
                        excluded: settings.excluded.includes(effort)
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
            {/* A search or quick filter already covers every matching model. */}
            {!filtered && <div className="flex flex-col gap-2.5 border-t border-line pt-3.5">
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
                    className={`${chip} px-2.5`}
                    aria-pressed={showOpen}
                    onClick={() => setShowOpen(!showOpen)}
                  >
                    Open weights
                  </button>
                  <button
                    className={`${chip} px-2.5`}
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
