import { useLayoutEffect, useRef } from 'preact/hooks';
import type { ReactNode } from 'react';
import { barGeometry } from './charts/bar-geometry';
import { BarPlot } from './charts/BarPlot';
import { ConfigurationDetails } from './charts/ConfigurationDetails';
import { Ranking } from './charts/Ranking';
import { cardPosition, measureRows, measureScatterRows, scatterGeometry, type ScatterGeometry } from './charts/scatter-geometry';
import { ScatterPlot } from './charts/ScatterPlot';
import { ScatterKey, ScoreTable } from './charts/ScoreTable';
import { useSelection, type ChartSelection } from './charts/selection';
import { currentCluster } from './charts/touch';
import { TouchDock } from './charts/TouchDock';
import type { Model } from './data/schema';
import { metrics, type Metric } from './formatModel';
import { useElementSize, useHydrated } from './hooks';
import { sortOrder, type Settings } from './settings';
import type { View } from './views';

type ChartProps<Mode extends View['mode'] = View['mode']> = {
  view: Extract<View, { mode: Mode }>;
  rows: readonly Model[];
  settings: Settings;
  phone: boolean;
  /** The family hovered in the model picker. */
  highlighted: string | null;
  /** What subscription estimates assume. Null for API prices. */
  disclosure: string | null;
};

/** Key this by view, so a new chart starts with nothing selected. */
export function Chart({ view, ...props }: ChartProps) {
  switch (view.mode) {
    case 'scatter': return <ScatterChart view={view} {...props} />;
    case 'bars': return props.phone ? <RankingChart view={view} {...props} /> : <BarChart view={view} {...props} />;
  }
}

function ChartFrame({ selection, children }: { selection: ChartSelection; children: ReactNode }) {
  return (
    <div ref={selection.container} className="chart-wrap" onKeyDown={(event) => { if (event.key === 'Escape') selection.clear(); }}>
      {children}
    </div>
  );
}

function chartText({ view, disclosure }: { view: View; disclosure: string | null }) {
  return {
    title: `${view.label}, ${disclosure ? 'estimated subscription pricing' : 'Artificial Analysis benchmarks'}`,
    description: disclosure ?? 'Artificial Analysis benchmark data.',
  };
}

const empty = (
  <div className="chart-empty">
    <strong>No models to display</strong>
    <span>Select a model with measurements for this view.</span>
  </div>
);

function axisLabel(metric: Metric, estimated: boolean) {
  if (metric !== 'cost') return metrics[metric].label;
  return estimated ? 'Estimated subscription cost per task' : 'API cost per task';
}

// The stage is keyed in the charts below, so the element being measured survives going from no models to some.
function ScatterChart(props: ChartProps<'scatter'>) {
  const { view: { id, metric }, settings, phone, highlighted, disclosure } = props;
  const ready = useHydrated();
  const { ref, width, height } = useElementSize();
  const linear = settings.linear.includes(id);
  const rows = measureScatterRows(props.rows, metric, linear);
  const selection = useSelection(rows, highlighted);
  if (!ready || !rows.length)
    return <ChartFrame selection={selection}><div key="stage" className="chart-stage" ref={ref}>{ready && empty}</div></ChartFrame>;

  const { labels: table, frontier } = settings;
  const geometry = scatterGeometry(rows, { metric, width, height, table, linear });
  const { points, left, right, stacked } = geometry;
  const cluster = currentCluster(points, selection);
  const axis = `${axisLabel(metric, disclosure !== null)} · ${linear ? 'linear' : 'log'} scale`;
  // A narrow plot has no free corner, so a pinned card sits below it instead of covering points.
  const cardBelow = table && stacked && selection.pinned !== null;
  const card = !phone && <DetailsCard rows={rows} metric={metric} selection={selection} placement={cardBelow ? 'below' : geometry} />;
  return (
    <ChartFrame selection={selection}>
      {phone && <TouchDock geometry={geometry} cluster={cluster} metric={metric} rows={rows} axis={axis} table={table} selection={selection} />}
      <div key="stage" className="chart-stage" ref={ref}>
        <ScatterPlot geometry={geometry} cluster={cluster} metric={metric} phone={phone} frontier={frontier} selection={selection} {...chartText(props)} />
        {!cardBelow && card}
      </div>
      {cardBelow && card}
      {!phone && <div style={stacked ? undefined : { marginLeft: left, width: right - left }}><ScatterKey axis={axis} table={table} /></div>}
      {table && <ScoreTable geometry={geometry} metric={metric} selection={selection} />}
    </ChartFrame>
  );
}

function BarChart(props: ChartProps<'bars'>) {
  const { view: { metric, label }, settings, highlighted } = props;
  const ready = useHydrated();
  const { ref, width, height } = useElementSize();
  const rows = measureRows(props.rows, metric);
  const selection = useSelection(rows, highlighted);
  if (!ready || !rows.length)
    return <ChartFrame selection={selection}><div key="stage" className="chart-stage" ref={ref}>{ready && empty}</div></ChartFrame>;

  const sort = sortOrder(metric, false, settings.sort);
  return (
    <ChartFrame selection={selection}>
      <div key="stage" className="chart-stage" ref={ref}>
        <BarPlot geometry={barGeometry(rows, { metric, width, height, bars: settings.bars, sort })} metric={metric} combined={settings.bars === 'combined'}
          selection={selection} available={width} label={label} bestAtEnd={metrics[metric].higherIsBetter === (sort === 'asc')} {...chartText(props)} />
        <DetailsCard rows={rows} metric={metric} selection={selection} placement={sort === 'desc' ? 'top-right' : 'top-left'} />
      </div>
    </ChartFrame>
  );
}

function RankingChart({ view: { metric }, settings, highlighted, ...props }: ChartProps<'bars'>) {
  const ready = useHydrated();
  const rows = measureRows(props.rows, metric);
  const selection = useSelection(rows, highlighted);
  return (
    <ChartFrame selection={selection}>
      {ready && (rows.length
        ? <Ranking rows={rows} metric={metric} grouped={settings.bars !== 'separate'} order={sortOrder(metric, true, settings.sort)} selection={selection} />
        : <div className="chart-stage">{empty}</div>)}
    </ChartFrame>
  );
}

/** Follows the pointer as a preview, then takes focus and clicks once pinned. */
function DetailsCard({ rows, metric, selection: { active, pinned, clear }, placement }: {
  rows: readonly Model[];
  metric: Metric;
  selection: ChartSelection;
  /** Over a scatter plot, the card finds a free spot of its own. */
  placement: 'below' | 'top-left' | 'top-right' | ScatterGeometry;
}) {
  const card = useRef<HTMLElement>(null);
  // The free spot depends on how tall the card came out, so it's only known once it's on the page.
  useLayoutEffect(() => {
    if (!card.current || typeof placement === 'string') return;
    const { left, top } = cardPosition(placement, active?.id, { width: card.current.offsetWidth, height: card.current.offsetHeight });
    card.current.style.translate = `${left}px ${top}px`;
  });
  useLayoutEffect(() => {
    if (placement === 'below' && pinned) card.current?.scrollIntoView({ block: 'nearest' });
  }, [placement === 'below', pinned?.id]);
  if (!active) return null;
  const named = typeof placement === 'string';
  return (
    <aside key={named ? placement : 'free'} ref={card} className={`configuration-details scroll-fade scroll-mt-[calc(var(--header-height)+12px)] ${pinned ? '' : 'pointer-events-none'}`}
      data-placement={named ? placement : 'free'} data-compact={(!named && placement.width < 760) || undefined} aria-label="Selected configuration" tabIndex={pinned ? 0 : undefined}>
      <ConfigurationDetails model={active} metric={metric} rows={rows} pinned={pinned !== null} onClose={clear} />
    </aside>
  );
}
