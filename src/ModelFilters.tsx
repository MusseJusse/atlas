import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { RefObject } from 'react';
import { efforts, filterReasoning } from './data/efforts';
import { filterSections, labFilters, noFilter, representative, type Filter } from './filter-sections';
import { format, metricLabel, shortName, type Metric } from './formatModel';
import { useBackdropClose, useHydrated } from './hooks';
import { Check, ChevronDown, RotateCcw, Search, X } from './Icons';
import { Logo } from './Logo';
import { LoadMore } from './LoadMore';
import { modelColor } from './model-presentation';
import { familyIds, type Family, type Model } from './models';
import { sameIds } from './preferences';
import { defaults, type Settings, type UpdateSettings } from './settings';

const pageSize = 40;
const chip = 'min-h-8 rounded-md border border-dashed border-line-2 px-2 text-[12px] text-fg-3 hover:bg-hover hover:text-fg aria-pressed:border-solid aria-pressed:border-transparent aria-pressed:bg-accent-soft aria-pressed:font-[550] aria-pressed:text-accent mobile:min-h-11 mobile:px-3 mobile:text-[14px]';
const filterChip = 'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-line bg-panel px-2.5 text-[12px] font-[500] whitespace-nowrap text-fg-2 hover:border-line-2 hover:bg-hover hover:text-fg focus-visible:-outline-offset-2 aria-pressed:border-transparent aria-pressed:bg-accent-soft aria-pressed:font-[550] aria-pressed:text-accent mobile:h-9 mobile:px-3 mobile:text-[13px] phone:bg-surface';

/** Show the picker with focus on Done or in its search field. Synchronous, so iOS raises the keyboard. */
export function openFilters(dialog: HTMLDialogElement, focus: 'done' | 'search') {
  dialog.showModal();
  dialog.querySelector<HTMLElement>(focus === 'search' ? 'input' : '.sheet-done')?.focus({ preventScroll: true });
}

/** The model picker: a drawer over the chart on desktop, a full-screen sheet on phones. */
export function ModelFilters({ dialog, open, onClose, settings, update, frontier, metric, price, onHighlight }: {
  dialog: RefObject<HTMLDialogElement | null>;
  open: boolean;
  onClose: () => void;
  settings: Settings;
  update: UpdateSettings;
  /** Families on the drawn frontier. The rest of the selection is dimmed. Null when no frontier is drawn. */
  frontier: ReadonlySet<string> | null;
  metric: Metric;
  /** Applies the chart's pricing to a row's numbers. */
  price: (rows: Model[]) => Model[];
  onHighlight: (family: string | null) => void;
}) {
  const { selected, excluded } = settings;
  const ready = useHydrated();
  const backdrop = useBackdropClose();
  const touchStart = useRef(0);
  const [filter, setFilter] = useState(noFilter);
  const [limit, setLimit] = useState(pageSize);
  // Models turned off this visit stay listed, so focus stays on the row and the change can be undone.
  const [turnedOff, setTurnedOff] = useState<readonly string[]>([]);
  const { query, selectedOnly, lab, browse } = filter;
  const filtered = Boolean(query.trim() || selectedOnly || lab);
  const whileSearching = query.trim() ? 'phone:hidden' : '';

  function narrow(patch: Partial<Filter>) {
    setFilter({ ...filter, ...patch });
    setLimit(pageSize);
  }
  function select(next: readonly string[]) {
    setTurnedOff([...turnedOff, ...selected.filter((id) => !next.includes(id))]);
    update({ selected: next });
  }
  function toggle(ids: readonly string[]) {
    const others = selected.filter((id) => !ids.includes(id));
    select(ids.every((id) => selected.includes(id)) ? others : [...new Set([...selected, ...ids])]);
  }
  function usePreset(next: readonly string[]) {
    setTurnedOff([]);
    update({ selected: next });
  }
  function clearFilter() {
    narrow({ query: '', selectedOnly: false, lab: null });
    dialog.current?.querySelector('input')?.focus();
  }
  function closed() {
    narrow({ query: '', selectedOnly: false, lab: null });
    setTurnedOff([]);
    onHighlight(null);
    // The close event arrives late, so the picker can already be open again.
    if (dialog.current?.open) return;
    onClose();
    // The dialog can't return focus to a closed menu or to a point whose model was just removed. Until it's hidden, focus stays inside it.
    if (document.activeElement === document.body || dialog.current?.contains(document.activeElement))
      [...document.querySelectorAll<HTMLElement>('[aria-controls="model-filters"]')].find((trigger) => trigger.checkVisibility())?.focus();
  }

  // New results start at the top. Phones scroll the whole sheet and desktop scrolls the list.
  useLayoutEffect(() => {
    dialog.current?.scrollTo(0, 0);
    dialog.current?.querySelector('.model-catalog')?.scrollTo(0, 0);
  }, [open, query, selectedOnly, lab]);
  // Bring newly listed models into view instead of appending them below the fold.
  useEffect(() => {
    if (browse) dialog.current?.querySelector('[data-section="Other"]')?.scrollIntoView({ block: 'start' });
  }, [browse]);
  // Fixed layers keep their height when the iOS keyboard opens, so pad the sheet by the hidden part.
  useEffect(() => {
    const viewport = window.visualViewport;
    const fit = () => dialog.current?.style.setProperty('--keyboard', `${Math.max(0, innerHeight - (viewport?.height ?? innerHeight))}px`);
    viewport?.addEventListener('resize', fit);
    return () => viewport?.removeEventListener('resize', fit);
  }, []);

  return (
    <dialog
      ref={dialog}
      id="model-filters"
      aria-label="Model filters"
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-[368px] max-w-none overflow-hidden border-0 bg-bg p-0 text-fg shadow-[var(--shadow-pop)] backdrop:bg-transparent phone:left-0 phone:w-auto phone:overflow-auto phone:overscroll-contain phone:bg-panel phone:shadow-none phone:motion-safe:animate-[fade-in_160ms_ease-out]"
      onClose={closed}
      {...backdrop}
      onKeyDown={(event) => {
        if (event.key !== '/' || event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        event.currentTarget.querySelector('input')?.focus();
      }}
    >
      {/* Closed at first, so the prerendered page leaves this out and stays small. */}
      {ready && <div className="flex h-full flex-col gap-3.5 pr-[var(--drawer-pr)] pb-4 pl-5 [--drawer-pr:max(20px,env(safe-area-inset-right))] [scrollbar-color:var(--line-2)_var(--bg)] [scrollbar-width:thin] short:gap-3 [&>:not(.model-catalog)]:shrink-0 phone:h-auto phone:min-h-full phone:pb-[calc(24px+var(--keyboard,0px)+env(safe-area-inset-bottom))] phone:pl-4 phone:[--drawer-pr:16px]">
        <div className="sticky top-0 z-[1] -mr-[var(--drawer-pr)] -ml-5 flex flex-col gap-3 bg-bg pr-[var(--drawer-pr)] pl-5 short:gap-2.5 phone:-ml-4 phone:gap-2.5 phone:bg-panel phone:pb-1 phone:pl-4">
          <div className="-mr-[var(--drawer-pr)] -ml-5 flex h-[var(--header-height)] items-center gap-2 border-b border-line pr-[var(--drawer-pr)] pl-5 phone:-ml-4 phone:pl-4">
            <h2 className="flex-1 text-[18px] font-[650] tracking-[-0.3px]">
              Models <span className="ml-1 text-[12px] font-normal tracking-normal text-fg-3 tabular-nums">{selected.length} selected</span>
            </h2>
            <button className="flex size-8 items-center justify-center rounded-md text-fg-2 hover:bg-hover hover:text-accent mobile:size-10 phone:size-11"
              aria-label="Reset filters and settings" title="Reset filters and settings"
              onClick={() => {
                update(defaults);
                setTurnedOff([]);
                narrow(noFilter);
              }}>
              <RotateCcw size={14} aria-hidden="true" />
            </button>
            <button className="sheet-done -mr-2.5 inline-flex h-9 items-center justify-center rounded-md px-2.5 text-[14px] font-[550] text-accent hover:bg-hover mobile:h-10 mobile:text-[15px] phone:h-11"
              onClick={() => dialog.current?.close()}>
              Done
            </button>
          </div>
          <SearchField query={query} onChange={(query) => narrow({ query })} />
          <div role="group" aria-label="Quick filters" className="flex min-w-0 items-center gap-1.5 overflow-x-auto overscroll-x-contain py-0.5 [scrollbar-width:none]">
            <button className={filterChip} aria-pressed={selectedOnly} onClick={() => {
              setTurnedOff([]);
              narrow({ selectedOnly: !selectedOnly });
            }}>
              Selected <span className="text-[11px] tabular-nums opacity-80">{selected.length}</span>
            </button>
            <span aria-hidden="true" className="h-4 w-px shrink-0 bg-line" />
            {labFilters.map((option) => (
              <button key={option.lab} className={filterChip} aria-pressed={lab === option.lab} onClick={() => narrow({ lab: lab === option.lab ? null : option.lab })}>
                {option.name}
              </button>
            ))}
          </div>
        </div>
        {open && (
          <>
            <div role="group" aria-label="Model selection" className={`seg-track ${whileSearching}`}>
              {[
                { label: 'Default', ids: defaults.selected },
                { label: 'All', ids: familyIds },
                { label: 'Clear', ids: [] },
              ].map(({ label, ids }) => (
                <button key={label} className="seg-btn mobile:min-h-11 mobile:text-[13px]" aria-pressed={sameIds(selected, ids)} onClick={() => usePreset(ids)}>{label}</button>
              ))}
            </div>
            <div className="model-catalog scroll-fade min-h-0 flex-1 overflow-y-auto py-1 pr-1 [--fade-surface:var(--bg)] phone:flex-none phone:overflow-visible phone:[--fade-surface:var(--panel)]"
              // Dragging the results puts the keyboard away, as native search lists do.
              onTouchStart={(event) => { touchStart.current = event.touches[0]?.clientY ?? 0; }}
              onTouchMove={(event) => {
                const touch = event.touches[0];
                // A tap can wobble a few pixels, and hiding the keyboard then would move the row away from it.
                if (touch && Math.abs(touch.clientY - touchStart.current) > 10) dialog.current?.querySelector('input')?.blur();
              }}>
              {filterSections(filter, new Set([...selected, ...turnedOff])).map(({ name, items }) => (
                <div key={name} className="mb-4 last:mb-0 mobile:scroll-mt-[calc(var(--header-height)+108px)]" data-section={name}>
                  <div className="mb-1 flex items-baseline gap-2.5 px-1.5 mobile:mb-0 mobile:items-center">
                    <h3 className="flex-1 text-[13px] font-[600] mobile:text-[15px]">{name}</h3>
                    {name !== 'Frontier' && items.length > 0 && (
                      <button className="-my-1 min-h-6 min-w-6 text-right text-[12px] text-fg-3 hover:text-accent mobile:my-0 mobile:min-h-11 mobile:min-w-11 mobile:text-[14px]"
                        aria-label={`Toggle all ${name.toLowerCase()} models`} onClick={() => toggle(items.map((item) => item.family))}>
                        All
                      </button>
                    )}
                  </div>
                  {items.slice(0, limit).map((item) => (
                    <FamilyRow key={item.family} family={item} selected={selected.includes(item.family)}
                      dimmed={frontier !== null && selected.includes(item.family) && !frontier.has(item.family)}
                      quote={representative(price(item.variants), price(filterReasoning(item.variants, excluded)), metric === 'intelligence' ? 'cost' : metric)}
                      metric={metric === 'intelligence' ? 'cost' : metric}
                      onToggle={() => toggle([item.family])} onHighlight={onHighlight} />
                  ))}
                  {items.length > limit && <LoadMore key={limit} onVisible={() => setLimit(limit + pageSize)}>Showing {limit} of {items.length}…</LoadMore>}
                  {!items.length && (
                    <div className="flex flex-col items-start gap-1.5 px-1.5 py-2 text-[12px] text-fg-2">
                      <p className="m-0">{selectedOnly && !query && !lab ? 'No models are selected.' : 'No models match. Try another search or clear filters.'}</p>
                      {filtered && <button className="min-h-8 text-[12px] font-[550] text-accent hover:underline mobile:min-h-11 mobile:text-[13px]" onClick={clearFilter}>Clear filters</button>}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div className={whileSearching}>
              <h3 className="text-[13px] font-[600] mobile:text-[15px]">Reasoning</h3>
              <div className="mt-2 grid grid-cols-3 gap-1">
                {efforts.map((effort) => (
                  <button key={effort} className={chip} aria-pressed={!excluded.includes(effort)}
                    onClick={() => update({ excluded: excluded.includes(effort) ? excluded.filter((other) => other !== effort) : [...excluded, effort] })}>
                    {effort}
                  </button>
                ))}
              </div>
            </div>
            {/* A search or quick filter already covers every matching model. */}
            {!filtered && (
              <div className="flex flex-col gap-2.5 border-t border-line pt-3.5">
                <button className="inline-flex min-h-10 items-center gap-1.5 self-start text-left text-[13px] font-[550] text-accent hover:underline mobile:min-h-11 mobile:text-[14px]"
                  aria-expanded={browse} onClick={() => narrow({ browse: !browse })}>
                  {browse ? 'Show fewer models' : 'Show more models'}
                  <ChevronDown size={14} aria-hidden="true" className={browse ? 'rotate-180' : undefined} />
                </button>
                {browse && (
                  <div className="flex gap-2">
                    <button className={chip} aria-pressed={filter.open} onClick={() => narrow({ open: !filter.open })}>Open weights</button>
                    <button className={chip} aria-pressed={filter.older} onClick={() => narrow({ older: !filter.older })}>Older models</button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>}
    </dialog>
  );
}

function SearchField({ query, onChange }: { query: string; onChange: (query: string) => void }) {
  return (
    <div className="flex h-10 items-center rounded-lg border border-line-2 bg-panel text-fg-2 focus-within:border-accent focus-within:ring-1 focus-within:ring-accent focus-within:ring-inset hover:border-fg-3 mobile:h-11 phone:border-transparent phone:focus-within:border-transparent phone:bg-surface">
      <label className="flex h-full min-w-0 flex-1 items-center gap-2 pl-3">
        <Search size={14} aria-hidden="true" />
        <input
          className="h-full min-w-0 flex-1 appearance-none border-0 bg-transparent text-[13px] text-fg placeholder:text-fg-2 focus-visible:outline-none mobile:text-[16px] [&::-webkit-search-cancel-button]:hidden"
          type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
          placeholder="Search models" aria-label="Search models" value={query} onChange={(event) => onChange(event.target.value)}
          // Every match is already listed, so on phones Enter only puts the keyboard away.
          onKeyDown={(event) => { if (event.key === 'Enter' && matchMedia('(max-width: 600px)').matches) event.currentTarget.blur(); }}
        />
      </label>
      {query ? (
        <button className="flex size-10 shrink-0 items-center justify-center rounded-md text-fg-3 hover:text-fg mobile:size-11" aria-label="Clear search"
          onClick={(event) => {
            event.currentTarget.parentElement?.querySelector('input')?.focus();
            onChange('');
          }}>
          <X size={16} aria-hidden="true" />
        </button>
      ) : <kbd className="mr-3 flex size-5 items-center justify-center rounded-[4px] border border-line font-sans text-[11px] text-fg-3 mobile:hidden">/</kbd>}
    </div>
  );
}

function FamilyRow({ family: { family, model, variants }, selected, dimmed, quote, metric, onToggle, onHighlight }: {
  family: Family;
  selected: boolean;
  dimmed: boolean;
  quote: Model | undefined;
  metric: Metric;
  onToggle: () => void;
  onHighlight: (family: string | null) => void;
}) {
  const score = quote && quote.intelligence !== null ? format(quote.intelligence, 'intelligence') : null;
  const value = quote && quote[metric] !== null ? format(quote[metric], metric, metric !== 'cost') : null;
  const details = [
    `${variants.length} ${variants.length === 1 ? 'configuration' : 'configurations'}`,
    ...(score ? [`Score ${score}`] : []),
    ...(quote && value ? [`${metricLabel(quote, metric)} ${value}`] : []),
  ].join(' · ');
  return (
    <button
      className={`group flex min-h-8 w-full items-center gap-2 rounded-md px-1.5 text-left text-[13px] text-fg-2 [contain-intrinsic-size:auto_32px] [content-visibility:auto] hover:bg-hover hover:text-fg aria-pressed:font-[550] aria-pressed:text-fg short:min-h-7 mobile:min-h-11 mobile:text-[14px] phone:gap-1.5 phone:text-[13.5px] ${dimmed ? 'opacity-50 hover:opacity-100 focus-visible:opacity-100' : ''}`}
      aria-pressed={selected}
      aria-description={details}
      title={`${model.name}, ${details}`}
      onClick={onToggle}
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') onHighlight(family); }}
      onPointerLeave={() => onHighlight(null)}
    >
      <Logo model={model} size={15} />
      <span className="min-w-0 flex-1 truncate">{shortName(model)}</span>
      {quote && (
        <span aria-hidden="true" data-picker-preview="" className="flex shrink-0 items-baseline justify-end gap-1.5 text-[11.5px] font-normal whitespace-nowrap tabular-nums mobile:text-[12px] phone:gap-1">
          <span className="min-w-[2.1rem] text-right font-[550] text-fg-2 group-aria-pressed:text-fg phone:min-w-[1.95rem]">{score}</span>
          <span className="min-w-[3rem] text-right text-fg-3 phone:min-w-[2.8rem]">{value}</span>
        </span>
      )}
      <span aria-hidden="true" style={{ '--model-color': modelColor(model) }}
        className="flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-control-border text-on-accent group-aria-pressed:border-transparent group-aria-pressed:bg-[var(--model-color)]">
        {selected && <Check size={11} strokeWidth={3.25} />}
      </span>
    </button>
  );
}
