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
import { ModelList } from './ModelList';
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
import { usePage } from './usePage';
import { segment, segments } from './segments';
import {
  getLoadedChartSettings,
  getLoadedSidebar,
  loadChartSettings,
  loadSidebar,
  preloadBenchmarkSearch,
} from './routes';

const scatterViews = views.filter((view) => view.mode === 'scatter');
const barViews = views.filter((view) => view.mode === 'bars');
const verticalOptions = barViews.map((view) => ({ id: view.id, label: metrics[view.metric].label }));
const horizontalOptions = [
  ...scatterViews.map((view) => ({ id: view.id, label: metrics[view.metric].label })),
  { id: 'models', label: 'Models, ranked', divider: true },
] as const satisfies readonly ChoiceOption<ViewId | 'models'>[];

const emptyFrontier = new Set<string>();

export function Benchmarks() {
  usePage('Atlas · AI model benchmarks');
  const search = typeof location === 'undefined' ? '' : location.search;
  const [settings, setSettings] = useState(() => readSettings(search));
  // Picker and URL changes define the comparison list. Sidebar toggles only change what's plotted.
  const [comparison, setComparison] = useState(settings.selected);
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

  const view = views.find((view) => view.id === active) ?? views[0]!;
  const { scatter, linear, score } = resolveView(view, settings);
  const subscription = usesSubscriptionPricing(view.id, settings);

  const rows = useMemo(
    () => visibleModelsFromStore(settings.selected, []),
    [settings.selected, catalogVersion],
  );
  const pricedRows = useMemo(
    () => subscriptionRowsFromStore(rows, settings),
    [rows, settings.pricingMode, settings.subscriptionPlans, settings.countResets, pricingVersion],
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
    [subscription, plotted, settings.countResets, pricingVersion],
  );
  // Only compute frontier family set when frontier highlighting is actually enabled.
  const frontier = useMemo(
    () =>
      settings.frontier
        ? new Set(
            paretoFrontier(
              subscription ? chartRows.filter((row) => row.taskPricing?.basis === 'subscription') : chartRows,
              view.metric,
              (model) => model[score],
            ).map((model) => model.family),
          )
        : emptyFrontier,
    [settings.frontier, chartRows, view.metric, score, subscription],
  );

  // Keep the axis switch within reach above a potentially long phone ranking.
  const phoneRanking = phone && !scatter;
  const horizontalMenu = (
    <ChoiceMenu
      name="Horizontal axis"
      label={scatter ? `${metrics[view.metric].label}, ${linear ? 'linear' : 'log'}` : 'Models, ranked'}
      options={horizontalOptions}
      current={scatter ? view.id : 'models'}
      choose={(id) => { if (id !== 'models') setActive(id); else if (scatter) setActive('intelligence'); }}
      side={phoneRanking ? 'below' : 'above'}
      align={phoneRanking ? 'start' : 'end'}
    >
      {scatter ? <span className="choice-lbl">{metrics[view.metric].label}<span className="narrow-hide">, {linear ? 'linear' : 'log'}</span></span> : undefined}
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
  useLayoutEffect(() => {
    const pop = () => {
      const nextSearch = location.search;
      const preload = preloadBenchmarkSearch(nextSearch);
      const apply = () => {
        const nextSettings = readSettings(nextSearch);
        setSettings(nextSettings);
        setComparison(nextSettings.selected);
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
  const pickerTrigger = {
    onPointerEnter: warmSidebar,
    onFocus: warmSidebar,
    'aria-haspopup': 'dialog',
    'aria-controls': 'model-filters',
    'aria-expanded': pickerOpen !== false,
    'aria-keyshortcuts': '/',
  } as const;
  const count = `${settings.selected.length} ${settings.selected.length === 1 ? 'model' : 'models'}`;

  return (
    <div className="app-shell" data-chart={view.mode}>
      <a href="#benchmark-workspace" className="sr-only skip-link">
        Skip to benchmarks
      </a>
      <SiteHeader current="benchmarks" onCurrent={() => setActive(views[0].id)} />
      {SidebarComponent ? (
        <SidebarComponent
          settings={settings}
          update={(patch) => {
            if (patch.selected) setComparison(patch.selected);
            update(patch);
          }}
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
      <ModelList comparison={comparison} selected={settings.selected} onChange={(selected) => update({ selected })} onHighlight={setHighlighted}>
        <button {...pickerTrigger} className="model-search" onClick={() => setPickerOpen('search')}>
          <Search size={15} aria-hidden="true" />
          Search models
          <span className="sr-only">, {count} selected</span>
          <kbd aria-hidden="true" className="kbd-hint">/</kbd>
        </button>
      </ModelList>
      <main id="benchmark-workspace" tabIndex={-1} className="ws-main">
        <h1 className="sr-only">Model benchmarks</h1>
        <section className="chart-section" id={view.id} aria-label={view.label}>
          <h2 className="sr-only">{view.label}</h2>
          <div className="tb-row">
            <div className="tb-axes">
              <ChoiceMenu
                name="Vertical axis"
                label={scatter ? scoreLabels[score] : metrics[view.metric].label}
                options={verticalOptions}
                current={scatter ? 'intelligence' : view.id}
                choose={(id) => { if (!(scatter && id === 'intelligence')) setActive(id); }}
                side="below"
                align="start"
              />
            </div>
            {scatter && (
              <div className="tb-scatter">
                <FrontierToggle settings={settings} update={update} />
                <ScaleToggle label={view.label} linear={linear} setLinear={setLinear} />
              </div>
            )}
            <div className={scatter ? 'tb-actions' : 'tb-actions tb-actions-end'}>
              <button {...pickerTrigger} className="models-btn" onClick={() => setPickerOpen('list')}>
                <Search size={14} aria-hidden="true" />{count}
              </button>
              <ChartOptions settings={settings} update={update} descending={descending} pricing={pricing} scatter={scatter} />
            </div>
            <div className="tb-phone-row">
              <button
                {...pickerTrigger}
                className="phone-search"
                onTouchStart={warmSidebar}
                onClick={() => {
                  keyboardProxy.current?.focus({ preventScroll: true });
                  warmSidebar?.();
                  setPickerOpen('search');
                }}
              >
                <Search size={16} aria-hidden="true" />
                <span className="sr-only">Search models, </span>{settings.selected.length} selected
              </button>
              <input ref={keyboardProxy} aria-hidden="true" tabIndex={-1} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off"
                autoCapitalize="off" spellCheck={false} className="kbd-proxy" />
              <ChartSettingsSheet phone={phone} settings={settings} update={update} descending={descending} pricing={pricing} scatter={scatter} linear={linear} setLinear={setLinear} viewLabel={view.label} />
            </div>
          </div>
          {phoneRanking && <div className="ranking-axis-menu">{horizontalMenu}</div>}
          {subscription && (
            <p className="sub-note">
              <strong>Estimated subscription pricing.</strong>{' '}
              Assumes one model uses the full allowance.{' '}
              {settings.countResets ? 'Counts confirmed bonus resets.' : 'Excludes bonus resets.'}
              {hasFallback && ' Models without a subscription estimate use API prices.'}
              {scatter && settings.frontier && ' The frontier compares subscription estimates only.'}
              {scatter && !linear && chartRows.some((row) => row.cost === 0) && ' Log scale hides $0 configurations.'}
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
          <div className="chart-foot">
            <p className="chart-desc">
              {viewDescriptions[view.id]}
              {!subscription && view.metric === 'cost' && ' Costs use API prices.'}
            </p>
            {!phoneRanking && <div className="chart-hmenu">{horizontalMenu}</div>}
          </div>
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
          <span className="sr-only">Snapshot captured </span>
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
    <details ref={menu} className="gear-wrap" onToggle={(event) => {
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
    <div className={segments} role="group" aria-label={`${label} axis scale`}>
      <button className={`${segment} seg-scale`} aria-pressed={linear} onClick={() => setLinear(true)}>Linear</button>
      <button className={`${segment} seg-scale`} aria-pressed={!linear} onClick={() => setLinear(false)}>Log</button>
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
