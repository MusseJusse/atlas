import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { chartRows } from './chart-rows';
import { Chart } from './Charts';
import { pricingDisclosure, subscriptionRows } from './data/subscriptions';
import { formatUtcDate } from './formatDate';
import { useMediaQuery, useSearchShortcut } from './hooks';
import { ModelFilters, openFilters } from './ModelFilters';
import { fetchedAt, paretoFrontier, selectedModels, type Model } from './models';
import { savePreferences } from './preferences';
import { readSettings, settingsUrl, type Settings } from './settings';
import { SiteHeader } from './SiteHeader';
import { Toolbar } from './Toolbar';
import { defaultView, views } from './views';
import './charts/chart-extras.css';

export function Benchmarks() {
  const [settings, setSettings] = useState(() => readSettings(typeof location === 'undefined' ? '' : location.search));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const filters = useRef<HTMLDialogElement>(null);
  const phone = useMediaQuery('(max-width: 600px)');

  function update(patch: Partial<Settings>) {
    const { selected, excluded, view } = patch;
    savePreferences({
      ...(selected && { selected }),
      ...(excluded && { excluded }),
      ...(view && { chart: view === defaultView() ? undefined : view }),
    });
    setSettings((current) => ({ ...current, ...patch }));
  }
  const showFilters = (focus: 'done' | 'search') => {
    if (!filters.current) return;
    openFilters(filters.current, focus);
    setFiltersOpen(true);
  };
  useSearchShortcut(() => showFilters('search'));

  // A layout effect, so the URL is saved with the view. Any later and a quick Back or Forward gets overwritten.
  useLayoutEffect(() => {
    const url = settingsUrl(settings);
    if (url !== (location.search || '/')) history.replaceState(null, '', url);
  }, [settings]);

  const view = views.find((view) => view.id === settings.view)!;
  const { mode, metric } = view;
  const scatter = mode === 'scatter';
  const linear = settings.linear.includes(view.id);
  const subscription = metric === 'cost' && settings.pricing.mode === 'subscription';
  const price = (rows: Model[]) => (subscription ? subscriptionRows(rows, settings.pricing) : rows);
  const priced = price(selectedModels(settings.selected));
  const measured = chartRows(priced, view, { linear, excluded: settings.excluded });
  const plotted = scatter && settings.frontier && subscription ? measured.filter((row) => row.taskPricing?.basis === 'subscription') : measured;
  const frontier = scatter && settings.frontier ? new Set(paretoFrontier(plotted, metric).map((row) => row.family)) : null;
  // The picker opens and closes over the chart, which can hold a thousand points and doesn't change with it.
  const chart = useMemo(() => (
    <Chart key={view.id} view={view} rows={plotted} settings={settings} phone={phone} highlighted={highlighted}
      disclosure={subscription ? pricingDisclosure(plotted, settings.pricing.countResets) : null} />
  ), [settings, phone, highlighted]);

  return (
    <div className="app-shell">
      <a href="#benchmark-workspace" className="sr-only skip-link">Skip to benchmarks</a>
      <SiteHeader current="benchmarks" onCurrent={() => update({ view: defaultView() })} />
      <ModelFilters dialog={filters} open={filtersOpen} onClose={() => setFiltersOpen(false)} settings={settings} update={update}
        frontier={frontier} metric={metric} price={price} onHighlight={setHighlighted} />
      <main id="benchmark-workspace" tabIndex={-1} className="ws-main">
        <h1 className="sr-only">Model benchmarks</h1>
        <section className="chart-section" id={view.id} aria-label={view.label}>
          <h2 className="sr-only">{view.label}</h2>
          <Toolbar settings={settings} update={update} view={view} phone={phone} filtersOpen={filtersOpen} showFilters={showFilters} />
          {subscription && <SubscriptionNote rows={plotted} settings={settings} frontier={frontier !== null} hidesFree={scatter && !linear && chartRows(priced, view, { linear: true, excluded: settings.excluded }).some((row) => row.cost === 0)} />}
          {chart}
          {view.mode === 'bars' && <p className="chart-desc">{view.description}{metric === 'cost' && !subscription && ' Costs use API prices.'}</p>}
        </section>
      </main>
      <footer className="ws-foot">
        <span>Data from <a href="https://artificialanalysis.ai/" target="_blank" rel="noreferrer">Artificial Analysis</a></span>
        <span title={`Snapshot captured ${fetchedAt}`}>Snapshot captured <time dateTime={fetchedAt}>{formatUtcDate(fetchedAt)}</time></span>
      </footer>
    </div>
  );
}

/** What the estimated prices on the chart assume, and which rows they leave out. */
function SubscriptionNote({ rows, settings, frontier, hidesFree }: { rows: readonly Model[]; settings: Settings; frontier: boolean; hidesFree: boolean }) {
  return (
    <p className="sub-note">
      <strong>Estimated subscription pricing.</strong> Assumes one model uses the full allowance.{' '}
      {settings.pricing.countResets ? 'Counts confirmed bonus resets.' : 'Excludes bonus resets.'}
      {rows.some((row) => row.taskPricing?.basis === 'api-fallback') && ' Models without a subscription estimate use API prices.'}
      {frontier && ' The frontier compares subscription estimates only.'}
      {hidesFree && ' Log scale hides $0 configurations.'}
    </p>
  );
}
