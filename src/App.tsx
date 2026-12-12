import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import './preact-lite';
import { Search, Settings2 } from './Icons';
import {
  getPricingVersion,
  loadSubscriptions,
  pricingDisclosureFromStore,
  subscribePricing,
  subscriptionRowsFromStore,
  usesSubscriptionPricing,
} from './pricing-store';
import { Chart } from './Charts';
import { visibleChartRows } from './chart-rows';
import type { PickerOpen } from './Sidebar';
import type { ChartOptionsProps } from './ChartSettingsMenu';
import { Selection } from './Selection';
import { ChoiceMenu, type ChoiceOption } from './ChoiceMenu';
import { useMediaQuery } from './useMediaQuery';
import {
  fetchedAt,
  getCatalogVersion,
  paretoFrontier,
  subscribeCatalog,
  visibleModelsFromStore,
} from './catalog-store';
import { metrics, resolveView, scoreLabels, viewDescriptions, views, type ViewId } from './chart-definitions';
import { chartDescending, readSettings, readView, writeSettings, type Settings } from './state';
import { formatUtcDate } from './formatDate';
import { SiteHeader } from './SiteHeader';
import { markNavigation, usePage } from './usePage';
import { segment, segments } from './segments';
import {
  getLoadedChartSettings,
  getLoadedPage,
  getLoadedSidebar,
  loadChartSettings,
  loadSidebar,
  preloadBenchmarkSearch,
  preloadPage,
} from './routes';

const menuItem = 'inline-flex min-h-10 w-full items-center gap-2.5 rounded-md px-2 text-[13px] text-fg hover:bg-hover phone:min-h-11 phone:text-[15px]';

function currentPage() {
  return typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('page');
}

export function App() {
  const [page, setPage] = useState(currentPage);
  const [, setRouteTick] = useState(0);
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
    if (!page || getLoadedPage(page)) return;
    let active = true;
    void preloadPage(page)?.then(() => { if (active) setRouteTick((t) => t + 1); }).catch(() => {});
    return () => { active = false; };
  }, [page]);

  useEffect(() => {
    // Preact has no transitions, so a navigation waits for a cold page chunk before committing.
    // Otherwise Suspense swaps the current page for its fallback while the chunk loads. Only the
    // latest navigation commits, so an abandoned click leaves no URL, scroll or focus change behind.
    let navigation = 0;
    const whenLoaded = (next: string | null, search: string, commit: () => void) => {
      const id = ++navigation;
      const run = () => {
        if (id === navigation) commit();
      };
      const loading = getLoadedPage(next) ? null : preloadPage(next) ?? (next === null ? preloadBenchmarkSearch(search) : null);
      if (loading) void loading.catch(() => {}).finally(run);
      else run();
    };
    // Read the URL again on commit, since the current page may replace its query while waiting.
    const pop = () => whenLoaded(currentPage(), location.search, () => setPage(currentPage()));
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest('a') : null;
      if (!target || target.target || target.hasAttribute('download')) return;
      const href = target.getAttribute('href');
      if (href !== '/' && href !== '?page=efficiency' && href !== '?page=vibes' && href !== '?page=changelog') return;
      event.preventDefault();
      const url = target.href;
      const parsed = new URL(url);
      const nextPage = parsed.searchParams.get('page');
      whenLoaded(nextPage, parsed.search, () => {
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
    return () => {
      window.removeEventListener('popstate', pop);
      document.removeEventListener('click', click);
    };
  }, []);
  const LoadedPage = getLoadedPage(page);
  if (LoadedPage) return <LoadedPage />;
  if (page === 'changelog' || page === 'efficiency' || page === 'vibes') {
    return (
      <p className="p-7 text-[14px] text-fg-2" role="status">
        Loading {page}…
      </p>
    );
  }
  return <Benchmarks />;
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
  const [pickerOpen, setPickerOpen] = useState<PickerOpen>(false);
  const [sidebarMod, setSidebarMod] = useState(getLoadedSidebar);
  const [catalogVersion, setCatalogVersion] = useState(getCatalogVersion);
  const [pricingVersion, setPricingVersion] = useState(getPricingVersion);
  const keyboardProxy = useRef<HTMLInputElement>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const phone = useMediaQuery('(max-width: 600px)');
  const update = useCallback(
    (patch: Partial<Settings>) => setSettings((current) => ({ ...current, ...patch })),
    [],
  );

  useEffect(() => subscribeCatalog(() => setCatalogVersion(getCatalogVersion())), []);
  useEffect(() => subscribePricing(() => setPricingVersion(getPricingVersion())), []);

  useEffect(() => {
    if (pickerOpen === false || sidebarMod) return;
    let activeLoad = true;
    void loadSidebar().then((mod) => { if (activeLoad) setSidebarMod(mod); });
    return () => { activeLoad = false; };
  }, [pickerOpen, sidebarMod]);

  useEffect(() => {
    if (settings.pricingMode !== 'subscription') return;
    void loadSubscriptions();
  }, [settings.pricingMode]);

  // Open the model picker with `/` even before the lazy Sidebar chunk has loaded.
  useEffect(() => {
    if (pickerOpen !== false && sidebarMod) return;
    function keyboard(event: KeyboardEvent) {
      const typing =
        event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
        || event.target instanceof HTMLSelectElement || (event.target instanceof HTMLElement && event.target.isContentEditable);
      const otherDialog = document.querySelector('dialog[open]') !== null;
      if (event.key === '/' && !typing && !otherDialog && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        void loadSidebar().then(setSidebarMod);
        setPickerOpen('search');
      }
      if (event.key === 'Escape' && pickerOpen !== false) {
        setPickerOpen(false);
      }
    }
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [pickerOpen, sidebarMod]);

  const deferredSettings = settings;
  const deferredActive = active;

  const view = views.find((view) => view.id === active) ?? views[0]!;
  const { scatter, linear, score } = resolveView(view, settings);
  const subscription = usesSubscriptionPricing(view.id, settings);

  const chartView = views.find((v) => v.id === deferredActive) ?? views[0]!;
  const chartResolved = resolveView(chartView, deferredSettings);
  const chartSubscription = usesSubscriptionPricing(chartView.id, deferredSettings);
  const rows = useMemo(
    () => visibleModelsFromStore(deferredSettings.selected, []),
    [deferredSettings.selected, catalogVersion],
  );
  const pricedRows = useMemo(
    () => subscriptionRowsFromStore(rows, deferredSettings),
    [rows, deferredSettings.pricingMode, deferredSettings.subscriptionPlans, deferredSettings.countResets, pricingVersion],
  );
  const chartRows = useMemo(
    () => visibleChartRows(chartSubscription ? pricedRows : rows, chartView, deferredSettings),
    [chartSubscription, pricedRows, rows, chartView, deferredSettings],
  );
  // With the frontier on, subscription pricing compares subscription estimates only.
  const plotted = useMemo(
    () => (chartSubscription && chartResolved.scatter && deferredSettings.frontier ? chartRows.filter((row) => row.taskPricing?.basis === 'subscription') : chartRows),
    [chartSubscription, chartResolved.scatter, deferredSettings.frontier, chartRows],
  );
  const pricingContext = useMemo(
    () => (chartSubscription ? pricingDisclosureFromStore(plotted, deferredSettings.countResets) : undefined),
    [chartSubscription, plotted, deferredSettings.countResets, pricingVersion],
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

  const horizontalMenu = (side: 'above' | 'below', align: 'start' | 'end') => (
    <ChoiceMenu
      name="Horizontal axis"
      label={scatter ? `${metrics[view.metric].label}, ${linear ? 'linear' : 'log'}` : 'Models, ranked'}
      options={horizontalOptions}
      current={scatter ? view.id : 'models'}
      choose={(id) => { if (id !== 'models') setActive(id); else if (scatter) setActive('intelligence'); }}
      side={side}
      align={align}
    >
      {/* The narrowest phones keep the metric whole and leave the scale to the ticks and the settings sheet. */}
      {scatter ? <span className="truncate">{metrics[view.metric].label}<span className="narrow:hidden">, {linear ? 'linear' : 'log'}</span></span> : undefined}
    </ChoiceMenu>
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
  }, [settings, active, pricingVersion]);
  useEffect(() => {
    const pop = () => {
      const nextSearch = location.search;
      const preload = preloadBenchmarkSearch(nextSearch);
      const apply = () => {
        setSettings(readSettings(nextSearch));
        setActive(readView(nextSearch));
      };
      if (preload) void preload.catch(() => {}).finally(apply);
      else apply();
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);

  const warmSidebar = !sidebarMod ? () => void loadSidebar().then(setSidebarMod).catch(() => {}) : undefined;
  const SidebarComponent = sidebarMod?.Sidebar;

  return (
    // Short windows, such as a phone held sideways, keep a 640px layout and scroll, so the chart never crushes its captions.
    <div className="grid h-dvh min-h-[640px] grid-rows-[var(--header-height)_minmax(0,1fr)_auto] phone:block phone:h-auto phone:min-h-0">
      <a
        href="#benchmark-workspace"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-40 focus:rounded-md focus:bg-panel focus:p-3"
      >
        Skip to benchmarks
      </a>
      <SiteHeader current="benchmarks" onCurrent={() => setActive(views[0].id)} />
      {SidebarComponent ? (
        <SidebarComponent
          settings={settings}
          update={update}
          open={pickerOpen}
          setOpen={setPickerOpen}
          frontier={frontier}
          onHighlight={setHighlighted}
        />
      ) : (
        <aside id="model-filters" className="hidden" aria-label="Model filters" role="dialog" aria-modal>
          <h2>
            Models <span>{settings.selected.length} selected</span>
          </h2>
        </aside>
      )}
      <main
        id="benchmark-workspace"
        tabIndex={-1}
        className="mx-7 mt-6 mb-2 min-h-0 min-w-0 rounded-[14px] bg-panel [outline:none] short:mt-4 compact:mx-5 mobile:mx-4 mobile:mt-4 mobile:mb-0 phone:mx-0 phone:mt-0 phone:rounded-none"
      >
        <h1 className="sr-only">Model benchmarks</h1>
        <section
          className="chart-section flex h-full flex-col px-6 pt-4 pb-3 phone:h-auto mobile:px-4 mobile:pb-5"
          id={view.id}
          aria-label={view.label}
        >
          <h2 className="sr-only">{view.label}</h2>
          {/* Above the chart and sticky phone ranking axis (z-2), so dropdowns and focus rings paint cleanly over the plot. */}
          <div className="relative z-[5] flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 phone:gap-y-3">
            {/* Phones put both axis menus first, so switching charts never waits below a long ranking. */}
            <div className="flex gap-2 phone:w-full">
              <ChoiceMenu
                name="Vertical axis"
                label={scatter ? scoreLabels[score] : metrics[view.metric].label}
                options={verticalOptions}
                current={scatter ? 'intelligence' : view.id}
                choose={(id) => { if (!(scatter && id === 'intelligence')) setActive(id); }}
                side="below"
                align="start"
              />
              <div className="hidden min-w-0 phone:flex">{horizontalMenu('below', 'start')}</div>
            </div>
            {scatter && (
              <div className="ml-auto flex items-center gap-4 phone:hidden">
                <FrontierToggle settings={settings} update={update} />
                <ScaleToggle label={view.label} linear={linear} setLinear={setLinear} />
              </div>
            )}
            <div className={`flex items-center gap-3 phone:hidden ${scatter ? '' : 'ml-auto'}`}>
              <button
                className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-line pr-2 pl-3 text-[13px] text-fg-2 hover:border-line-2 hover:bg-hover hover:text-fg aria-expanded:border-accent aria-expanded:text-accent"
                onPointerEnter={warmSidebar}
                onFocus={warmSidebar}
                onClick={() => {
                  warmSidebar?.();
                  setPickerOpen('list');
                }}
                aria-haspopup="dialog"
                aria-controls="model-filters"
                aria-expanded={pickerOpen !== false}
                aria-keyshortcuts="/"
              >
                <Search size={14} aria-hidden="true" />
                <span><span className="font-[600] text-fg">{settings.selected.length}</span> {settings.selected.length === 1 ? 'model' : 'models'}</span>
                <kbd aria-hidden="true" className="flex size-5 items-center justify-center rounded-[4px] border border-line font-sans text-[11px] text-fg-3 mobile:hidden">/</kbd>
              </button>
              <ChartOptions settings={settings} update={update} descending={descending} pricing={pricing} scatter={scatter} />
            </div>
            {/* Phones get a search field to open the picker, and every chart option in one sheet. */}
            <div className="hidden w-full gap-2 phone:flex">
              <button
                className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl bg-surface px-3 text-left text-[15px] text-fg-2 hover:bg-hover aria-expanded:text-accent"
                onTouchStart={warmSidebar}
                onClick={() => {
                  // iOS only raises the keyboard for focus inside a tap, and the picker's own field mounts later,
                  // so a hidden field takes focus now and hands it to the picker's field once it opens.
                  keyboardProxy.current?.focus({ preventScroll: true });
                  warmSidebar?.();
                  setPickerOpen('search');
                }}
                aria-haspopup="dialog"
                aria-controls="model-filters"
                aria-expanded={pickerOpen !== false}
              >
                <Search size={16} aria-hidden="true" className="shrink-0" />
                <span className="flex-1 truncate">Search models</span>
                <span className="shrink-0 text-[13px] font-[550] text-fg">{settings.selected.length} selected</span>
              </button>
              {/* Matches the picker's field, so the keyboard iOS raises for it is already the search keyboard. */}
              <input ref={keyboardProxy} aria-hidden="true" tabIndex={-1} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off"
                autoCapitalize="off" spellCheck={false} className="pointer-events-none fixed top-0 left-0 size-px border-0 p-0 text-[16px] opacity-0" />
              <ChartSettingsSheet phone={phone} settings={settings} update={update} descending={descending} pricing={pricing} scatter={scatter} linear={linear} setLinear={setLinear} viewLabel={view.label} />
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
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 pt-2 mobile:pt-3">
            <p className="m-0 min-w-0 flex-1 basis-[280px] text-[12px] leading-5 text-pretty text-fg-2">
              {viewDescriptions[view.id]}
              {!subscription && view.metric === 'cost' && ' Costs use API prices.'}
            </p>
            <div className="ml-auto phone:hidden">{horizontalMenu('above', 'end')}</div>
          </div>
        </section>
      </main>
      <footer className="phone:border-t phone:border-line flex flex-wrap items-center justify-between gap-x-5 gap-y-1 px-7 py-3 short:py-2 text-[12px] leading-5 text-fg-3 compact:px-5 mobile:px-4 mobile:pt-5 mobile:pb-[calc(20px+env(safe-area-inset-bottom))]">
        <span>
          Data from{' '}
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
          Snapshot captured{' '}
          <time dateTime={fetchedAt}>
            {formatUtcDate(fetchedAt, 'short')}
          </time>
        </span>
      </footer>
    </div>
  );
}

function useChartSettingsMod(enabled: boolean) {
  const [mod, setMod] = useState(getLoadedChartSettings);
  useEffect(() => {
    if (!enabled || mod) return;
    let active = true;
    void loadChartSettings().then((loaded) => { if (active) setMod(loaded); });
    return () => { active = false; };
  }, [enabled, mod]);
  const warm = !mod ? () => void loadChartSettings().then(setMod).catch(() => {}) : undefined;
  return [mod, warm] as const;
}

/** The chart settings menu above 600px. Phones use ChartSettingsSheet. */
function ChartOptions(props: Omit<ChartOptionsProps, 'ranking'>) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const [settingsMod, warm] = useChartSettingsMod(open);
  const Panel = settingsMod?.ChartOptionsPanel;
  return (
    <details ref={menu} className="group relative shrink-0" onToggle={(event) => {
      setOpen(event.currentTarget.open);
    }} onClickCapture={(event) => {
      if (!menu.current?.open && event.target instanceof Element && event.target.closest('summary')) warm?.();
    }} onBlur={(event) => {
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
        className="flex size-9 cursor-pointer list-none items-center justify-center rounded-lg border border-line text-fg-2 group-open:border-accent group-open:text-accent hover:border-line-2 hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden"
        aria-label="Chart settings"
        title="Chart settings"
        onPointerEnter={warm}
        onFocus={warm}
      >
        <Settings2 size={17} aria-hidden="true" />
      </summary>
      {open && Panel && <Panel {...props} menuRef={menu} />}
    </details>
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
      title="Highlight configurations that no other beats on both axes."
      onClick={() => update({ frontier: !settings.frontier })}
    >
      <Selection checked={settings.frontier} />
      Frontier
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
function ChartSettingsSheet({
  phone,
  settings,
  update,
  descending,
  pricing,
  scatter,
  linear,
  setLinear,
  viewLabel,
}: Omit<ChartOptionsProps, 'ranking'> & {
  phone: boolean;
  linear: boolean;
  setLinear: (linear: boolean) => void;
  viewLabel: string;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [settingsMod, warm] = useChartSettingsMod(open);
  const Dialog = settingsMod?.ChartSettingsDialog;
  return (
    <>
      <button
        ref={button}
        className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface text-fg-2 hover:bg-hover hover:text-fg aria-expanded:bg-accent-soft aria-expanded:text-accent"
        aria-label="Chart settings"
        aria-haspopup="dialog"
        aria-expanded={open}
        onTouchStart={warm}
        onClick={() => {
          warm?.();
          setOpen(true);
        }}
      >
        <Settings2 size={18} aria-hidden="true" />
      </button>
      {open && Dialog && (
        <Dialog
          phone={phone}
          buttonRef={button}
          settings={settings}
          update={update}
          descending={descending}
          pricing={pricing}
          scatter={scatter}
          onClose={() => setOpen(false)}
        >
          {/* The toolbar's Frontier and scale toggles move in here on phones. */}
          <FrontierToggle settings={settings} update={update} wide />
          <div className="flex min-h-11 w-full items-center justify-between gap-3 px-2 text-[15px]">
            Scale
            <ScaleToggle label={viewLabel} linear={linear} setLinear={setLinear} />
          </div>
        </Dialog>
      )}
    </>
  );
}
