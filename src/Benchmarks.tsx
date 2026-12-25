import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import './preact-lite';
import { Search, Settings2 } from './Icons';
import {
  pricingDisclosureFromStore,
  pricingStore,
  subscriptionRowsFromStore,
} from './pricing-store';
import { Chart } from './Charts';
import { visibleChartRows } from './chart-rows';
import type { PickerOpen } from './Sidebar';
import type { ChartOptionsProps } from './ChartSettingsMenu';
import { Selection } from './Selection';
import { ChoiceMenu, useDetailsMenu, type ChoiceOption } from './ChoiceMenu';
import { useMediaQuery } from './useMediaQuery';
import {
  catalogStore,
  fetchedAt,
  paretoFrontier,
  visibleModelsFromStore,
} from './catalog-store';
import { metrics, resolveView, viewDescriptions, views, type View, type ViewId } from './chart-definitions';
import {
  chartDescending,
  defaultView,
  readSavedView,
  readSettings,
  readView,
  saveView,
  writeSettings,
  type Settings,
} from './state';
import { COMPACT_SCATTER_FALLBACK_QUERY, isCompactViewport, PHONE_MEDIA_QUERY } from './view-preference';
import { formatUtcDate } from './formatDate';
import { SiteHeader } from './SiteHeader';
import { isSearchShortcut, usePage } from './usePage';
import { useLateStore, useLazyModule } from './lazy';
import { chartSettingsModule, preloadBenchmarkSearch, sidebarModule } from './routes';

const scatterViews = views.filter((view) => view.mode === 'scatter');
const barViews = views.filter((view) => view.mode === 'bars');
const verticalOptions = barViews.map((view) => ({ id: view.id, label: metrics[view.metric].label }));
const horizontalOptions = [
  ...scatterViews.map((view) => ({ id: view.id, label: metrics[view.metric].label })),
  { id: 'models', label: 'Models, ranked', divider: true },
] as const satisfies readonly ChoiceOption<ViewId | 'models'>[];

function matchingScatterView(current: View, fallback: ViewId): ViewId {
  if (current.metric === 'tokensTotal') return 'tokens-task';
  return scatterViews.find((candidate) => candidate.metric === current.metric)?.id ?? fallback;
}

export function Benchmarks() {
  usePage('Atlas · AI model benchmarks');
  const search = typeof location === 'undefined' ? '' : location.search;
  const [settings, setSettings] = useState(() => readSettings(search));
  const [savedView, setSavedView] = useState<ViewId | null>(() => readSavedView());
  const [active, setActive] = useState<ViewId>(() =>
    readView(search, { compact: isCompactViewport(), saved: savedView }),
  );
  const [pickerOpen, setPickerOpen] = useState<PickerOpen>(false);
  const [sidebarMod, warmSidebar] = useLazyModule(sidebarModule, pickerOpen);
  const catalog = useLateStore(catalogStore);
  const subscriptions = useLateStore(pricingStore);
  const keyboardProxy = useRef<HTMLInputElement>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const phone = useMediaQuery(PHONE_MEDIA_QUERY);
  const compact = useMediaQuery(COMPACT_SCATTER_FALLBACK_QUERY);
  const update = useCallback(
    (patch: Partial<Settings>) => setSettings((current) => ({ ...current, ...patch })),
    [],
  );
  const selectView = useCallback((next: ViewId) => {
    setActive(next);
    setSavedView(next);
    saveView(next);
  }, []);
  const warmRanking = useCallback(() => {
    void import('./charts/lazy-views').then((m) => m.rankingModule.load());
  }, []);

  useEffect(() => {
    if (settings.pricingMode !== 'subscription') return;
    void import('./data/subscriptions');
  }, [settings.pricingMode]);

  // Open the model picker with `/` even before the lazy Sidebar chunk has loaded.
  // A layout effect, so a `/` pressed right after Escape still opens it.
  useLayoutEffect(() => {
    if (pickerOpen !== false && sidebarMod) return;
    function keyboard(event: KeyboardEvent) {
      if (isSearchShortcut(event)) {
        event.preventDefault();
        warmSidebar?.();
        setPickerOpen('search');
      }
      if (event.key === 'Escape' && pickerOpen !== false) {
        setPickerOpen(false);
      }
    }
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [pickerOpen, sidebarMod]);

  const view = views.find((view) => view.id === active) ?? views[0]!;
  const lastBarView = useRef<ViewId>(view.mode === 'bars' ? view.id : 'intelligence');
  const lastScatterView = useRef<ViewId>(view.mode === 'scatter' ? view.id : 'cost-intelligence');
  if (view.mode === 'bars') lastBarView.current = view.id;
  else lastScatterView.current = view.id;
  const { scatter, linear } = resolveView(view, settings);
  // Subscription estimates apply only to the cost views.
  const pricing = view.metric === 'cost';
  const subscription = pricing && settings.pricingMode === 'subscription';

  const rows = useMemo(
    () => visibleModelsFromStore(settings.selected),
    [settings.selected, catalog],
  );
  const pricedRows = useMemo(
    () => subscriptionRowsFromStore(rows, settings),
    [rows, settings.pricingMode, settings.subscriptionPlans, settings.countResets, subscriptions],
  );
  const chartRows = useMemo(
    () => visibleChartRows(subscription ? pricedRows : rows, view, settings),
    [subscription, pricedRows, rows, view, settings],
  );
  // With the frontier on, subscription pricing compares subscription estimates only.
  const plotted = useMemo(
    () => (subscription && scatter && settings.frontier ? chartRows.filter((row) => row.taskPricing?.basis === 'subscription') : chartRows),
    [subscription, scatter, settings.frontier, chartRows],
  );
  const pricingContext = useMemo(
    () => (subscription ? pricingDisclosureFromStore(plotted, settings.countResets) : undefined),
    [subscription, plotted, settings.countResets, subscriptions],
  );
  // Families the model picker emphasizes. Null when the chart draws no frontier.
  const frontier = useMemo(
    () =>
      scatter && settings.frontier
        ? new Set(paretoFrontier(plotted, view.metric).map((model) => model.family))
        : null,
    [scatter, settings.frontier, plotted, view.metric],
  );

  const descending = chartDescending(view.metric, phone, settings.descending);
  const setLinear = (next: boolean) =>
    update({ linear: next ? [...new Set([...settings.linear, view.id])] : settings.linear.filter((id) => id !== view.id) });
  // A linear scale would plot these, so say why they're missing.
  const hidesFree = useMemo(
    () => subscription && scatter && !linear
      && visibleChartRows(pricedRows, view, { ...settings, linear: [view.id] }).some((row) => row.cost === 0),
    [subscription, scatter, linear, pricedRows, view, settings],
  );
  const hasFallback = plotted.some((row) => row.taskPricing?.basis === 'api-fallback');

  // A layout effect, so the URL is saved with the view. Any later and a quick Back or Forward gets overwritten.
  useLayoutEffect(() => {
    const nextUrl = writeSettings(settings, active, defaultView(compact), savedView !== null && savedView !== active);
    if (nextUrl !== (location.search || '/')) history.replaceState(null, '', nextUrl);
  }, [settings, active, compact, savedView]);
  useLayoutEffect(() => {
    let navigation = 0;
    const pop = () => {
      const id = ++navigation;
      const nextSearch = location.search;
      // App is switching to another page. Reading settings from its URL would overwrite that history entry.
      if (new URLSearchParams(nextSearch).has('page')) return;
      const preload = preloadBenchmarkSearch(nextSearch);
      const apply = () => {
        // A newer Back or Forward has replaced this one while its chart was loading.
        if (id !== navigation) return;
        const saved = readSavedView();
        setSavedView(saved);
        setSettings(readSettings(nextSearch));
        setActive(readView(nextSearch, { compact: isCompactViewport(), saved }));
      };
      if (preload) void preload.catch(() => {}).finally(apply);
      else apply();
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);

  const SidebarComponent = sidebarMod?.Sidebar;

  return (
    <div className="app-shell">
      <a href="#benchmark-workspace" className="sr-only skip-link">
        Skip to benchmarks
      </a>
      <SiteHeader current="benchmarks" onCurrent={() => selectView(defaultView(compact))} />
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
        <aside id="model-filters" hidden />
      )}
      <main id="benchmark-workspace" tabIndex={-1} className="ws-main">
        <h1 className="sr-only">Model benchmarks</h1>
        <section className="chart-section" id={view.id} aria-label={view.label}>
          <h2 className="sr-only">{view.label}</h2>
          <div className="tb-row">
            <div className="tb-axes">
              <ChoiceMenu
                name="Vertical axis"
                label={metrics[scatter ? 'intelligence' : view.metric].label}
                options={verticalOptions}
                current={scatter ? 'intelligence' : view.id}
                choose={(id) => { if (!(scatter && id === 'intelligence')) selectView(id); }}
                align="start"
              />
              {scatter && <span className="axis-vs" aria-hidden="true">vs</span>}
              <ChoiceMenu
                name="Horizontal axis"
                label={scatter ? `${metrics[view.metric].label}, ${linear ? 'linear' : 'log'}` : 'Models, ranked'}
                options={horizontalOptions}
                current={scatter ? view.id : 'models'}
                choose={(id) => { if (id !== 'models') selectView(id); else if (scatter) selectView(lastBarView.current); }}
                align="end"
              >
                {scatter ? <span className="choice-lbl">{metrics[view.metric].label}</span> : undefined}
              </ChoiceMenu>
            </div>
            {scatter && (
              <div className="tb-scatter">
                <FrontierToggle settings={settings} update={update} />
                <ScaleToggle label={view.label} linear={linear} setLinear={setLinear} />
              </div>
            )}
            <div className={scatter ? 'tb-actions' : 'tb-actions tb-actions-end'}>
              <button
                className="models-btn"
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
                <span><span className="models-btn-n">{settings.selected.length}</span> {settings.selected.length === 1 ? 'model' : 'models'}</span>
                <kbd aria-hidden="true" className="kbd-hint">/</kbd>
              </button>
              <ChartOptions settings={settings} update={update} descending={descending} pricing={pricing} scatter={scatter} />
            </div>
            <div className="tb-phone-mode">
              <div className="seg-track phone-view-toggle" role="group" aria-label="Chart view">
                <button
                  className="seg-btn"
                  aria-pressed={scatter}
                  onClick={() => { if (!scatter) selectView(matchingScatterView(view, lastScatterView.current)); }}
                >
                  Scatter
                </button>
                <button
                  className="seg-btn"
                  aria-pressed={!scatter}
                  onTouchStart={scatter ? warmRanking : undefined}
                  onClick={() => { if (scatter) selectView(lastBarView.current); }}
                >
                  Rankings
                </button>
              </div>
            </div>
            <div className="tb-phone-row">
              <button
                className="phone-search"
                onTouchStart={warmSidebar}
                onClick={() => {
                  keyboardProxy.current?.focus({ preventScroll: true });
                  warmSidebar?.();
                  setPickerOpen('search');
                }}
                aria-haspopup="dialog"
                aria-controls="model-filters"
                aria-expanded={pickerOpen !== false}
              >
                <Search size={16} aria-hidden="true" />
                <span className="phone-search-t">Search models</span>
                <span className="phone-search-n">{settings.selected.length} selected</span>
              </button>
              <input ref={keyboardProxy} aria-hidden="true" tabIndex={-1} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off"
                autoCapitalize="off" spellCheck={false} className="kbd-proxy" />
              <ChartSettingsSheet phone={phone} settings={settings} update={update} descending={descending} pricing={pricing} scatter={scatter} linear={linear} setLinear={setLinear} viewLabel={view.label} />
            </div>
          </div>
          {subscription && (
            <p className="sub-note">
              <strong>Estimated subscription pricing.</strong>{' '}
              Assumes one model uses the full allowance.{' '}
              {settings.countResets ? 'Counts confirmed bonus resets.' : 'Excludes bonus resets.'}
              {hasFallback && ' Models without a subscription estimate use API prices.'}
              {scatter && settings.frontier && ' The frontier compares subscription estimates only.'}
              {hidesFree && ' Log scale hides $0 configurations.'}
            </p>
          )}
          <Chart
            phone={phone}
            view={view}
            rows={plotted}
            pricingContext={pricingContext}
            settings={settings}
            highlighted={highlighted}
          />
          {view.mode === 'bars' && (
            <p className="chart-desc">
              {viewDescriptions[view.id]}
              {!subscription && view.metric === 'cost' && ' Costs use API prices.'}
            </p>
          )}
        </section>
      </main>
      <footer className="ws-foot">
        <span>
          Data from{' '}
          <a href="https://artificialanalysis.ai/" target="_blank" rel="noreferrer">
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

/** The chart settings menu above 600px. Phones use ChartSettingsSheet. */
function ChartOptions(props: Omit<ChartOptionsProps, 'ranking'>) {
  const { menu, open, details } = useDetailsMenu();
  const [settingsMod, warm] = useLazyModule(chartSettingsModule, open);
  const Panel = settingsMod?.ChartOptionsPanel;
  return (
    <details {...details} className="gear-wrap">
      <summary
        className="gear-btn"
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
  wide?: boolean;
}) {
  return (
    <button
      className={wide ? 'frontier-wide' : 'frontier-btn'}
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
    <div className="seg-track" role="group" aria-label={`${label} axis scale`}>
      <button className="seg-btn seg-scale" aria-pressed={linear} onClick={() => setLinear(true)}>Linear</button>
      <button className="seg-btn seg-scale" aria-pressed={!linear} onClick={() => setLinear(false)}>Log</button>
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
  const [settingsMod, warm] = useLazyModule(chartSettingsModule, open);
  const Dialog = settingsMod?.ChartSettingsDialog;
  return (
    <>
      <button
        ref={button}
        className="phone-gear"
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
          <FrontierToggle settings={settings} update={update} wide />
          <div className="sheet-scale">
            Scale
            <ScaleToggle label={viewLabel} linear={linear} setLinear={setLinear} />
          </div>
        </Dialog>
      )}
    </>
  );
}
