import { lazy, Suspense, type ReactNode, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Search, Settings2 } from 'lucide-react';
import { PricingControls } from './PricingControls';
import { pricingDisclosure, subscriptionRows, usesSubscriptionPricing } from './data/subscriptions';
import { Chart } from './Charts';
import { visibleChartRows } from './chart-rows';
import { Sidebar } from './Sidebar';
import { Selection } from './Selection';
import { ChoiceMenu, type ChoiceOption } from './ChoiceMenu';
import { useMediaQuery } from './useMediaQuery';
import { fetchedAt, paretoFrontier, visibleModels } from './models';
import { metrics, resolveView, scoreLabels, viewDescriptions, views, type ViewId } from './chart-definitions';
import { chartDescending, readSettings, readView, writeSettings, type Settings } from './state';
import { formatUtcDate } from './formatDate';
import { SiteHeader } from './SiteHeader';
import { markNavigation, usePage } from './usePage';
import { segment, segments } from './segments';
import { getLoadedPage, loadChangelog, loadEfficiency, loadVibes, preloadPage } from './routes';

// The desktop menu and the phone sheet share these, and phones get larger rows.
const menuItem = 'inline-flex min-h-10 w-full items-center gap-2.5 rounded-md px-2 text-[13px] text-fg hover:bg-hover phone:min-h-11 phone:text-[15px]';
const menuLabel = 'px-2 pb-1 text-[13px] font-[600] text-fg phone:text-[15px]';

const LazyChangelog = lazy(() => loadChangelog().then(({ Changelog }) => ({ default: Changelog })));
const LazyEfficiency = lazy(() => loadEfficiency().then(({ Efficiency }) => ({ default: Efficiency })));
const LazyVibes = lazy(() => loadVibes().then(({ Vibes }) => ({ default: Vibes })));

function currentPage() {
  return typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('page');
}

export function App() {
  const [page, setPage] = useState(currentPage);
  // The page on screen. During a pending Back/Forward the URL already names the next page.
  const pageRef = useRef(page);
  pageRef.current = page;
  const pendingScrollTopRef = useRef(false);

  // Reset scroll in the same commit frame as the new page so the previous page never flashes at y=0.
  useLayoutEffect(() => {
    if (!pendingScrollTopRef.current) return;
    pendingScrollTopRef.current = false;
    window.scrollTo(0, 0);
  }, [page]);

  useEffect(() => {
    // Preact has no transitions, so a navigation waits for a cold page chunk before committing.
    // Otherwise Suspense swaps the current page for its fallback while the chunk loads. Only the
    // latest navigation commits, so an abandoned click leaves no URL, scroll or focus change behind.
    let navigation = 0;
    const whenLoaded = (next: string | null, commit: () => void) => {
      const id = ++navigation;
      const run = () => {
        if (id === navigation) commit();
      };
      const loading = getLoadedPage(next) ? null : preloadPage(next);
      if (loading) void loading.catch(() => {}).finally(run);
      else run();
    };
    // Read the URL again on commit, since the current page may replace its query while waiting.
    const pop = () => whenLoaded(currentPage(), () => setPage(currentPage()));
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest('a') : null;
      if (!target || target.target || target.hasAttribute('download')) return;
      const href = target.getAttribute('href');
      if (href !== '/' && href !== '?page=efficiency' && href !== '?page=vibes' && href !== '?page=changelog') return;
      event.preventDefault();
      const url = target.href;
      const nextPage = new URL(url).searchParams.get('page');
      whenLoaded(nextPage, () => {
        const samePage = pageRef.current === nextPage;
        // Only a click that swaps pages marks navigation, since the new page's mount consumes the mark.
        if (url === location.href) {
          // A pending Back/Forward already moved the URL here, so only the page has to follow.
          if (samePage) return;
          markNavigation();
          setPage(nextPage);
          return;
        }
        history.pushState(null, '', url);
        if (samePage) {
          window.dispatchEvent(new PopStateEvent('popstate'));
          window.scrollTo(0, 0);
        } else {
          markNavigation();
          pendingScrollTopRef.current = true;
          setPage(nextPage);
        }
      });
    };
    window.addEventListener('popstate', pop);
    document.addEventListener('click', click);
    // Warm lightweight secondary sections during idle time without competing with first paint or input.
    const warm = () => {
      void loadEfficiency().catch(() => {});
      void loadVibes().catch(() => {});
      void loadChangelog().catch(() => {});
    };
    const idleId = typeof window.requestIdleCallback === 'function'
      ? window.requestIdleCallback(warm, { timeout: 2500 })
      : null;
    const timer = idleId === null ? window.setTimeout(warm, 1500) : null;
    return () => {
      window.removeEventListener('popstate', pop);
      document.removeEventListener('click', click);
      if (idleId !== null && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleId);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);
  const LoadedPage = getLoadedPage(page);
  if (LoadedPage) return <LoadedPage />;
  const LazyPage = page === 'changelog' ? LazyChangelog : page === 'efficiency' ? LazyEfficiency : page === 'vibes' ? LazyVibes : null;
  return LazyPage ? (
    <Suspense
      fallback={
        <p className="p-7 text-[14px] text-fg-2" role="status">
          Loading {page}…
        </p>
      }
    >
      <LazyPage />
    </Suspense>
  ) : (
    <Benchmarks />
  );
}

const scatterViews = views.filter((view) => view.mode === 'scatter');
const barViews = views.filter((view) => view.mode === 'bars');
// Scatter plots always put Intelligence up, so the vertical menu lists what bars can rank,
// and the horizontal menu lists what Intelligence can be plotted against.
const verticalOptions = barViews.map((view) => ({ id: view.id, label: metrics[view.metric].label }));
const horizontalOptions = [
  ...scatterViews.map((view) => ({ id: view.id, label: metrics[view.metric].label })),
  { id: 'models', label: 'Models, ranked', divider: true },
] as const satisfies readonly ChoiceOption<ViewId | 'models'>[];

const emptyFrontier = new Set<string>();

function Benchmarks() {
  usePage('Atlas · AI model benchmarks');
  const search = typeof location === 'undefined' ? '' : location.search;
  const [settings, setSettings] = useState(() => readSettings(search));
  const [active, setActive] = useState(() => readView(search));
  const [pickerOpen, setPickerOpen] = useState(false);
  const keyboardProxy = useRef<HTMLInputElement>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const phone = useMediaQuery('(max-width: 600px)');
  const update = useCallback(
    (patch: Partial<Settings>) => setSettings((current) => ({ ...current, ...patch })),
    [],
  );
  // Defer heavy chart row derivation & SVG reconciliation so controls and picker checkboxes paint on the first frame.
  const deferredSettings = useDeferredValue(settings);
  const deferredActive = useDeferredValue(active);

  const view = views.find((view) => view.id === active) ?? views[0]!;
  const { scatter, linear, score } = resolveView(view, settings);
  const subscription = usesSubscriptionPricing(view.id, settings);
  const customized = subscription || (scatter
    ? !settings.labels || (phone && (linear || settings.frontier))
    : !settings.grouped || settings.descending !== null || (!phone && settings.combined));

  const chartView = views.find((v) => v.id === deferredActive) ?? views[0]!;
  const chartResolved = resolveView(chartView, deferredSettings);
  const chartSubscription = usesSubscriptionPricing(chartView.id, deferredSettings);
  const rows = useMemo(
    () => visibleModels(deferredSettings.selected, []),
    [deferredSettings.selected],
  );
  const pricedRows = useMemo(() => subscriptionRows(rows, deferredSettings),
    [rows, deferredSettings.pricingMode, deferredSettings.subscriptionPlans, deferredSettings.countResets]);
  const chartRows = useMemo(
    () => visibleChartRows(chartSubscription ? pricedRows : rows, chartView, deferredSettings),
    [chartSubscription, pricedRows, rows, chartView, deferredSettings],
  );
  // With the frontier on, subscription pricing compares subscription estimates only.
  const plotted = useMemo(
    () => (chartSubscription && chartResolved.scatter && deferredSettings.frontier ? chartRows.filter((row) => row.taskPricing?.basis === 'subscription') : chartRows),
    [chartSubscription, chartResolved.scatter, deferredSettings.frontier, chartRows],
  );
  const shown = useMemo(() => new Set(plotted.map((row) => row.family)).size, [plotted]);
  const pricingContext = useMemo(
    () => (chartSubscription ? pricingDisclosure(plotted, deferredSettings.countResets) : undefined),
    [chartSubscription, plotted, deferredSettings.countResets],
  );
  // Only compute frontier family set when frontier highlighting is actually enabled.
  const frontier = useMemo(
    () =>
      deferredSettings.frontier
        ? new Set(
            paretoFrontier(
              chartSubscription ? chartRows.filter((row) => row.taskPricing?.basis === 'subscription') : chartRows,
              chartView.metric,
              (model) => model[chartResolved.score],
            ).map((model) => model.family),
          )
        : emptyFrontier,
    [deferredSettings.frontier, chartRows, chartView.metric, chartResolved.score, chartSubscription],
  );

  const descending = chartDescending(view.metric, phone, settings.descending);
  const pricing = view.id === 'cost-intelligence' || view.id === 'cost-task';
  const setLinear = (next: boolean) =>
    update({ linear: next ? [...new Set([...settings.linear, view.id])] : settings.linear.filter((id) => id !== view.id) });
  const hasFallback = useMemo(
    () => !(scatter && settings.frontier) && chartRows.some((row) => row.cost !== null && row.taskPricing?.basis === 'api-fallback'),
    [scatter, settings.frontier, chartRows],
  );

  useEffect(() => {
    const nextUrl = writeSettings(settings, active);
    const currentUrl = location.search ? `?${location.search.slice(1)}` : '/';
    if (nextUrl !== currentUrl) history.replaceState(null, '', nextUrl);
  }, [settings, active]);
  useEffect(() => {
    const pop = () => {
      setSettings(readSettings(location.search));
      setActive(readView(location.search));
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);

  return (
    // Short windows, such as a phone held sideways, keep a 640px layout and scroll, so the chart never crushes its captions.
    <div className="grid h-dvh min-h-[640px] bg-panel grid-rows-[var(--header-height)_minmax(0,1fr)_auto] phone:block phone:h-auto phone:min-h-0">
      <a
        href="#benchmark-workspace"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-40 focus:rounded-md focus:bg-panel focus:p-3"
      >
        Skip to benchmarks
      </a>
      <SiteHeader current="benchmarks" onCurrent={() => setActive(views[0].id)} />
      <Sidebar
        settings={settings}
        update={update}
        open={pickerOpen}
        setOpen={setPickerOpen}
        frontier={frontier}
        onHighlight={setHighlighted}
      />
      <main
        id="benchmark-workspace"
        tabIndex={-1}
        className="min-h-0 min-w-0 [outline:none]"
      >
        <h1 className="sr-only">Model benchmarks</h1>
        <section
          className="chart-section flex h-full flex-col px-[var(--gutter)] phone:h-auto phone:pb-4"
          id={view.id}
          aria-label={view.label}
        >
          <h2 className="sr-only">{view.label}</h2>
          <div className="summit">
            <div className="axis-title">
              <ChoiceMenu
                name="Vertical axis"
                label={scatter ? scoreLabels[score] : metrics[view.metric].label}
                options={verticalOptions}
                current={scatter ? 'intelligence' : view.id}
                choose={(id) => { if (!(scatter && id === 'intelligence')) setActive(id); }}
                side="below"
                align="start"
              >
                <span className="truncate">{scatter || view.metric === 'intelligence' ? 'Intelligence' : metrics[view.metric].label}</span>
              </ChoiceMenu>
              <span className="font-sans text-[0.56em] text-fg-2">{scatter ? 'vs' : 'by'}</span>
              <ChoiceMenu
                name="Horizontal axis"
                label={scatter ? `${metrics[view.metric].label}, ${linear ? 'linear' : 'log'}` : 'Models, ranked'}
                options={horizontalOptions}
                current={scatter ? view.id : 'models'}
                choose={(id) => { if (id !== 'models') setActive(id); else if (scatter) setActive('intelligence'); }}
                side="below"
                align="start"
              >
                <span className="truncate">{scatter ? metrics[view.metric].label : 'Model'}</span>
              </ChoiceMenu>
            </div>
            <p className="m-0 mt-1 text-[14px] leading-5 text-pretty text-fg-2">
              {!phone ? viewDescriptions[view.id] : scatter
                ? 'Tap a dot for its reasoning level. Top left is best.'
                : metrics[view.metric].higherIsBetter ? 'Higher scores are better.' : 'Lower values are better.'}
            </p>
          </div>
          <div className="relative z-[5] mt-4 flex shrink-0 items-center gap-4 mobile:gap-3 phone:mt-3">
            <button
              className="flex min-h-9 min-w-0 items-center gap-2 rounded-full border border-line-2 bg-panel px-3 text-left text-[13px] text-fg-2 hover:bg-hover aria-expanded:border-accent aria-expanded:text-accent phone:min-h-11 phone:flex-1 phone:text-[15px]"
              onClick={() => {
                // iOS only raises the keyboard for focus inside a tap. Hand focus to the picker after it mounts.
                if (phone) keyboardProxy.current?.focus({ preventScroll: true });
                setPickerOpen(true);
              }}
              aria-haspopup="dialog"
              aria-controls="model-filters"
              aria-expanded={pickerOpen}
              aria-keyshortcuts="/"
            >
              <Search size={16} aria-hidden="true" className="shrink-0" />
              <span className="flex-1 truncate">Search models</span>
              <span className="ml-4 shrink-0 text-[13px] font-[550] text-fg tabular-nums mobile:ml-0">{shown} shown</span>
              <kbd aria-hidden="true" className="flex size-5 items-center justify-center rounded-[4px] border border-line font-sans text-[11px] text-fg-3 mobile:hidden">/</kbd>
            </button>
            <div className="flex flex-1 items-center gap-4 phone:hidden">
              {scatter && <FrontierToggle settings={settings} update={update} />}
              <div className="ml-auto flex items-center gap-3">
                {scatter && <ScaleToggle label={view.label} linear={linear} setLinear={setLinear} />}
                <ChartOptions customized={customized} settings={settings} update={update} descending={descending} pricing={pricing} scatter={scatter} />
              </div>
            </div>
            <div className="hidden phone:flex">
              <input ref={keyboardProxy} aria-hidden="true" tabIndex={-1} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off"
                autoCapitalize="off" spellCheck={false} className="pointer-events-none fixed top-0 left-0 size-px border-0 p-0 text-[16px] opacity-0" />
              <ChartSettingsSheet
                phone={phone}
                customized={customized}
              >
                <ChartOptionsItems settings={settings} update={update} descending={descending} pricing={pricing} scatter={scatter} ranking>
                  {/* The toolbar's Frontier and scale toggles move in here on phones. */}
                  <FrontierToggle settings={settings} update={update} wide />
                  <div className="flex min-h-11 w-full items-center justify-between gap-3 px-2 text-[15px]">
                    Scale
                    <ScaleToggle label={view.label} linear={linear} setLinear={setLinear} />
                  </div>
                </ChartOptionsItems>
              </ChartSettingsSheet>
            </div>
          </div>
          {subscription && (
            <p className="mt-2 mb-0 max-w-[80ch] shrink-0 text-[12px] leading-5 text-fg-2">
              <strong className="font-[600] text-fg">Estimated subscription pricing.</strong>{' '}
              Assumes one model uses the full allowance.{' '}
              {settings.countResets ? 'Counts confirmed bonus resets.' : 'Excludes bonus resets.'}
              {hasFallback && ' Models without a subscription estimate use API prices.'}
              {scatter && settings.frontier && ' The frontier compares subscription estimates only.'}
              {scatter && !linear && chartRows.some((row) => row.cost === 0) && ' Log scale hides $0 configurations.'}
            </p>
          )}
          <Chart
            phone={phone}
            view={chartView}
            rows={plotted}
            pricingContext={pricingContext}
            settings={deferredSettings}
            highlighted={highlighted}
          />
        </section>
      </main>
      <footer className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-[var(--gutter)] py-4 short:py-2 text-[12px] max-[350px]:flex-col max-[350px]:items-start leading-5 text-fg-3 phone:border-t phone:border-line phone:pb-[calc(16px+env(safe-area-inset-bottom))]">
        <span>
          {view.metric === 'cost' && !subscription ? 'API prices from ' : 'Data from '}
          <a
            className="underline-offset-4 hover:text-accent hover:underline"
            href="https://artificialanalysis.ai/"
            target="_blank"
            rel="noreferrer"
          >
            Artificial Analysis
          </a>
        </span>
        <span title={`Snapshot captured ${fetchedAt}`}>
          <span className="phone:hidden">Snapshot captured </span>
          <span className="hidden phone:inline">Captured </span>
          <time dateTime={fetchedAt}>
            {formatUtcDate(fetchedAt, 'short')}
          </time>
        </span>
      </footer>
    </div>
  );
}

/** The chart settings menu above 600px. Phones use ChartSettingsSheet. */
function ChartOptions({ customized, ...props }: Omit<ChartOptionsProps, 'ranking'> & { customized: boolean }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const fittedFromClick = useRef(false);
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<'below' | 'above'>('below');
  const fitMenu = useCallback(() => {
    const element = menu.current;
    if (!element) return;
    // Open toward whichever side of the trigger has more of the visible chart area.
    // Below 900px the sticky header covers the top of the page, so space above starts below it.
    const feed = element.closest('section')?.parentElement?.getBoundingClientRect();
    const stickyBottom = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
    const trigger = element.getBoundingClientRect();
    const below = Math.min(window.innerHeight, feed?.bottom ?? window.innerHeight) - trigger.bottom - 18;
    const above = trigger.top - Math.max(0, feed?.top ?? 0, stickyBottom) - 18;
    const next = below >= 240 || below >= above ? 'below' : 'above';
    setSide(next);
    // Cap the height to the chosen side, so every control stays reachable by scrolling the menu.
    element.style.setProperty('--chart-menu-height', `${Math.max(0, next === 'below' ? below : above)}px`);
  }, []);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && menu.current && !menu.current.contains(event.target))
        menu.current.open = false;
    };
    let raf = 0;
    const onResize = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        fitMenu();
      });
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', onResize);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [open, fitMenu]);
  return (
    <details ref={menu} className="group relative shrink-0" onToggle={(event) => {
      const isOpen = event.currentTarget.open;
      setOpen(isOpen);
      if (isOpen && !fittedFromClick.current) fitMenu();
      fittedFromClick.current = false;
    }} onClickCapture={(event) => {
      // Summary clicks run before the menu opens, so the first painted frame is already on the right side.
      if (!menu.current?.open && event.target instanceof Element && event.target.closest('summary')) {
        fittedFromClick.current = true;
        fitMenu();
      }
    }} onBlur={(event) => {
      // Close when keyboard focus leaves, as the axis menus do. A null target is a pointer press, which the outside listener handles.
      const next = event.relatedTarget;
      if (menu.current?.open && next instanceof Node && !menu.current.contains(next)) menu.current.open = false;
    }} onKeyDown={(event) => {
      if (event.key === 'Escape' && menu.current?.open) {
        menu.current.open = false;
        menu.current.querySelector('summary')?.focus();
        event.stopPropagation();
      }
    }}>
      <summary
        aria-description={customized ? 'Custom settings active' : undefined}
        className="relative flex size-9 cursor-pointer list-none items-center justify-center rounded-full border border-line-2 text-fg-2 group-open:border-accent group-open:text-accent hover:border-line-2 hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden"
        aria-label="Chart settings"
        title="Chart settings"
      >
        <Settings2 size={17} aria-hidden="true" />
        {customized && <span className="absolute top-0 right-0 size-2.5 rounded-full bg-accent ring-2 ring-panel" />}
      </summary>
      <div
        className={`absolute ${side === 'below' ? 'top-[calc(100%+6px)]' : 'bottom-[calc(100%+6px)]'} right-0 z-20 flex ${props.pricing ? 'w-[344px]' : 'w-[240px]'} max-w-[calc(100vw-64px)] scroll-fade flex-col [outline:none] items-start gap-0.5 overflow-y-auto overscroll-contain rounded-xl p-2 shadow-[var(--shadow-pop)]`}
        style={{ maxHeight: 'var(--chart-menu-height, 60dvh)' }}
        aria-label="Chart settings"
        // Focusable, so pressing a label or text inside keeps focus in the menu and the blur closer leaves it open.
        tabIndex={-1}
      >
        {open && <ChartOptionsItems {...props} ranking={false} />}
      </div>
    </details>
  );
}

type ChartOptionsProps = {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  descending: boolean;
  pricing: boolean;
  /** Only the options for the visible chart type are shown. */
  scatter: boolean;
  /** Phones show bar charts as rankings, which cannot combine reasoning bars. */
  ranking: boolean;
};

/** The chart settings list, shared by the desktop menu and the phone sheet. */
function ChartOptionsItems({ settings, update, descending, pricing, scatter, ranking, children }: ChartOptionsProps & {
  /** Extra scatter options, listed above Model labels. */
  children?: ReactNode;
}) {
  return (
    <>
      {pricing && <PricingControls settings={settings} update={update} />}
      {scatter ? (
        <>
          <span className={`${menuLabel} ${pricing ? 'pt-3' : 'pt-2'}`}>Scatter chart</span>
          {children}
          <button
            className={menuItem}
            aria-pressed={settings.labels}
            onClick={() => update({ labels: !settings.labels })}
          >
            <Selection checked={settings.labels} />
            Model labels
          </button>
        </>
      ) : (
        <>
          <span className={`${menuLabel} ${pricing ? 'pt-3' : 'pt-2'}`}>{ranking ? 'Ranking' : 'Bar chart'}</span>
          <button
            className={menuItem}
            aria-pressed={settings.grouped}
            onClick={() => update({ grouped: !settings.grouped })}
          >
            <Selection checked={settings.grouped} />
            Group by model
          </button>
          {!ranking && <button
            className={`${menuItem} disabled:opacity-50 disabled:hover:bg-transparent`}
            aria-pressed={settings.combined}
            disabled={!settings.grouped}
            title={settings.grouped ? 'Combine reasoning configurations into one bar per model.' : 'Group by model to combine reasoning bars.'}
            onClick={() => update({ combined: !settings.combined })}
          >
            <Selection checked={settings.combined} />
            Combine reasoning bars
          </button>}
          <div className={`${segments} mx-2 mt-2 mb-1 w-[calc(100%-16px)]`} role="group" aria-label={ranking ? 'Ranking order' : 'Bar order'}>
            {/* Re-selecting the current order must not pin it, or lower-is-better charts lose their default. */}
            <button className={segment} aria-pressed={descending} onClick={() => { if (!descending) update({ descending: true }); }}>
              Highest first
            </button>
            <button className={segment} aria-pressed={!descending} onClick={() => { if (descending) update({ descending: false }); }}>
              Lowest first
            </button>
          </div>
        </>
      )}
    </>
  );
}

function FrontierToggle({ settings, update, wide = false }: {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  /** The phone sheet gives it a full row. */
  wide?: boolean;
}) {
  return (
    <button
      className={wide
        ? menuItem
        : 'inline-flex min-h-9 items-center gap-2 rounded-md px-1 text-[13px] text-fg hover:text-accent aria-pressed:text-accent'}
      aria-pressed={settings.frontier}
      title="Highlight the highest scores at each budget, time or token limit."
      onClick={() => update({ frontier: !settings.frontier })}
    >
      <Selection checked={settings.frontier} />
      Show frontier
    </button>
  );
}

function ScaleToggle({ label, linear, setLinear }: { label: string; linear: boolean; setLinear: (linear: boolean) => void }) {
  return (
    <div className={segments} role="group" aria-label={`${label} axis scale`}>
      {/* "Log" alone would be under 44px wide, so both segments get a floor that fits "Linear". */}
      <button className={`${segment} phone:min-w-14`} aria-pressed={linear} onClick={() => setLinear(true)}>Linear</button>
      <button className={`${segment} phone:min-w-14`} aria-pressed={!linear} onClick={() => setLinear(false)}>Log</button>
    </div>
  );
}

/** A settings button that opens a bottom sheet on phones. The native dialog traps focus and closes on Escape. */
function ChartSettingsSheet({ phone, customized, children }: { phone: boolean; customized: boolean; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // Only a press that starts on the backdrop closes the sheet, not a drag out of it.
  const backdropPress = useRef(false);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  // Past the phone breakpoint the sheet's row is hidden, and a hidden modal would leave the page inert.
  useEffect(() => {
    if (!phone) dialog.current?.close();
  }, [phone]);
  return (
    <>
      <button
        ref={button}
        className="relative flex size-11 shrink-0 items-center justify-center rounded-full border border-line-2 bg-panel text-fg-2 hover:bg-hover hover:text-fg aria-expanded:bg-accent-soft aria-expanded:text-accent"
        aria-description={customized ? 'Custom settings active' : undefined}
        aria-label="Chart settings"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Settings2 size={18} aria-hidden="true" />
        {customized && <span className="absolute top-0 right-0 size-2.5 rounded-full bg-accent ring-2 ring-panel" />}
      </button>
      {open && (
        <dialog
          ref={dialog}
          className="m-0 mt-auto max-h-[85svh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-2xl border-0 bg-panel p-0 text-fg shadow-[var(--shadow-pop)] backdrop:bg-[rgb(9_14_26/0.4)] motion-safe:animate-[sheet-in_220ms_cubic-bezier(0.2,0.8,0.2,1)] motion-safe:backdrop:animate-[fade-in_220ms_ease-out]"
          aria-labelledby="chart-settings-title"
          onClose={() => {
            setOpen(false);
            // Safari doesn't focus a tapped button, so the dialog may have nothing to return focus to.
            // Past the breakpoint that button is hidden, so focus goes to the desktop settings menu instead.
            (phone ? button.current : document.querySelector<HTMLElement>('summary[aria-label="Chart settings"]'))?.focus();
          }}
          // A press on the backdrop lands on the dialog itself, since its content fills the sheet.
          onPointerDown={(event) => { backdropPress.current = event.target === event.currentTarget; }}
          onClick={(event) => { if (backdropPress.current && event.target === event.currentTarget) event.currentTarget.close(); }}
        >
          <div className="sticky top-0 z-[1] flex h-14 items-center border-b border-line bg-panel px-4">
            <h2 id="chart-settings-title" className="flex-1 text-[17px] font-[650]">Chart settings</h2>
            <button className="-mr-2.5 inline-flex h-11 items-center rounded-md px-2.5 text-[15px] font-[550] text-accent hover:bg-hover" onClick={() => dialog.current?.close()}>
              Done
            </button>
          </div>
          <div className="flex flex-col items-start gap-0.5 px-2 pt-2 pb-[calc(20px+env(safe-area-inset-bottom))]">{children}</div>
        </dialog>
      )}
    </>
  );
}
