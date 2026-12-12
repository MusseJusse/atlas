import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { MouseEvent } from 'react';
import { memo } from './preact-lite';
import { resolveChartInteraction } from './chart-interactions';
import { useHydrated } from './useHydrated';
import type { Model } from './data/schema';
import { scoreLabels, metrics, resolveView, type View } from './chart-definitions';
import { chartDescending, type Settings } from './state';
import { Scatter } from './charts/Scatter';
import {
  measureRows,
  measureScatterRows,
  scatterGeometry,
  scatterLabelGutter,
} from './charts/scatter-geometry';
import {
  getLoadedBarPlot,
  getLoadedInspector,
  getLoadedLegend,
  getLoadedRanking,
  loadBarPlot,
  loadInspector,
  loadLegend,
  loadRanking,
} from './charts/lazy-views';
import type { Interactions } from './charts/interactions';

function useSize(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 960, height: 640 });
  useLayoutEffect(() => {
    if (!enabled) return;
    const element = ref.current;
    if (!element) return;
    const resize = (width: number, height: number) => {
      // Round down: a plot even a subpixel wider than its box overflows, and Windows draws a scrollbar for it.
      width = Math.floor(width);
      height = Math.floor(height);
      setSize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      );
    };
    const measure = () => resize(element.clientWidth, element.clientHeight);
    measure();
    // Fonts can finish after React starts. Recheck chart dimensions without delaying controls.
    document.fonts.addEventListener('loadingdone', measure);
    const observer = new ResizeObserver(([entry]) => {
      if (entry) resize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', measure);
    };
  }, [enabled]);
  return { ref, ...size };
}

export const Chart = memo(function Chart({
  phone,
  view,
  rows,
  settings,
  highlighted,
  pricingContext,
}: {
  phone: boolean;
  view: View;
  rows: Model[];
  settings: Settings;
  highlighted: string | null;
  pricingContext?: string[];
  onHighlight?: (id: string | null) => void;
}) {
  const ready = useHydrated();
  const { scatter, linear, score } = resolveView(view, settings);
  const { ref, width, height } = useSize(ready && (scatter || !phone));
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  // Chart-local hover highlight (scatter end labels & ranking rows) stays isolated from App/Sidebar.
  const [localHighlighted, setLocalHighlighted] = useState<string | null>(null);
  const [prevViewId, setPrevViewId] = useState(view.id);
  const [barPlot, setBarPlot] = useState(getLoadedBarPlot);
  const [rankingMod, setRankingMod] = useState(getLoadedRanking);
  const [inspector, setInspector] = useState(getLoadedInspector);
  const [legendMod, setLegendMod] = useState(getLoadedLegend);

  if (prevViewId !== view.id) {
    setPrevViewId(view.id);
    setHoveredId(null);
    setPinnedId(null);
    setLocalHighlighted(null);
  }

  useEffect(() => {
    if (scatter) return;
    let active = true;
    if (phone) {
      if (!rankingMod) void loadRanking().then((mod) => { if (active) setRankingMod(mod); });
    } else if (!barPlot) {
      void loadBarPlot().then((mod) => { if (active) setBarPlot(mod); });
    }
    return () => { active = false; };
  }, [scatter, phone, barPlot, rankingMod]);

  const prepared = useMemo(
    () =>
      scatter
        ? { scatter: true, rows: measureScatterRows(rows, view.metric, linear, score) } as const
        : { scatter: false, rows: measureRows(rows, view.metric) } as const,
    [rows, view.metric, scatter, linear, score],
  );
  const validRows = prepared.rows;

  const scatterGeo = useMemo(
    () => (prepared.scatter && validRows.length > 0 ? scatterGeometry(prepared.rows, view.metric, width, height, settings.labels, linear, settings.frontier) : null),
    [prepared, validRows.length, view.metric, width, height, settings.labels, linear, settings.frontier],
  );

  const validFamilies = useMemo(() => new Set(validRows.map((row) => row.family)), [validRows]);
  const { pinned, activeModel } = resolveChartInteraction(validRows, pinnedId, hoveredId);
  const effectiveHighlight = localHighlighted ?? highlighted;
  const resolvedHighlight = effectiveHighlight && validFamilies.has(effectiveHighlight) ? effectiveHighlight : null;

  useEffect(() => {
    if (!activeModel || inspector) return;
    let active = true;
    void loadInspector().then((mod) => { if (active) setInspector(mod); });
    return () => { active = false; };
  }, [activeModel, inspector]);

  // Gate hover suppression on the *resolved* pin so filtering out a pinned model never locks hover.
  const resolvedPinnedRef = useRef(pinned);
  resolvedPinnedRef.current = pinned;

  const handleHover = useCallback((model: Model | null) => {
    // Always allow clearing stale hover state on mouseleave even while pinned, so later background clicks dismiss cleanly.
    if (model === null) {
      setHoveredId((previous) => (previous === null ? previous : null));
      return;
    }
    if (resolvedPinnedRef.current !== null) return;
    const next = model.id;
    setHoveredId((previous) => (previous === next ? previous : next));
  }, []);

  const handleTogglePin = useCallback((model: Model) => {
    setHoveredId(null);
    setPinnedId((previous) => (previous === model.id ? null : model.id));
  }, []);

  const handleHighlight = useCallback((id: string | null) => {
    setLocalHighlighted((previous) => (previous === id ? previous : id));
  }, []);

  const interactions = useMemo<Interactions>(
    () => ({
      pinned,
      activeModel,
      highlighted: resolvedHighlight,
      hover: handleHover,
      togglePin: handleTogglePin,
      highlight: handleHighlight,
    }),
    [pinned, activeModel, resolvedHighlight, handleHover, handleTogglePin, handleHighlight],
  );

  const container = useRef<HTMLDivElement>(null);
  const detailsBelow = scatter && ready && phone;
  // The point, label, or legend button that pinned the card, so closing it returns focus to that exact control.
  const pinOrigin = useRef<HTMLElement | SVGElement | null>(null);

  // Narrow plots drop direct labels, so the legend follows the measured plot width.
  const showLegend = ready && scatter && settings.labels && scatterLabelGutter(width, true) === 0;
  useEffect(() => {
    if (!showLegend || legendMod) return;
    let active = true;
    void loadLegend().then((mod) => { if (active) setLegendMod(mod); });
    return () => { active = false; };
  }, [showLegend, legendMod]);

  const closeOnBackground = useCallback((event: MouseEvent<SVGSVGElement>) => {
    if (
      event.target instanceof SVGRectElement &&
      event.target.classList.contains('chart-background')
    ) {
      setPinnedId(null);
      setHoveredId(null);
    }
  }, []);

  const clearSelection = useCallback(() => {
    // Keep keyboard users in the chart when removing the inspector's focused control:
    // the pinned plot point, or the pressed configuration in a phone ranking.
    const origin = pinOrigin.current?.isConnected ? pinOrigin.current : null;
    pinOrigin.current = null;
    const trigger = origin ?? container.current?.querySelector<HTMLElement | SVGGElement>('g[aria-pressed="true"], .ranking-configurations button[aria-pressed="true"]');
    trigger?.focus({ preventScroll: true });
    // A card below the plot may have scrolled the point away, so bring it back clear of the sticky bar.
    if (detailsBelow) trigger?.scrollIntoView({ block: 'center' });
    setPinnedId(null);
    setHoveredId(null);
  }, [detailsBelow]);

  const BarView = barPlot?.BarChartView;
  const RankingComponent = rankingMod?.Ranking;
  const Overlay = inspector?.InspectorOverlay;
  const Legend = legendMod?.ScatterLegend;

  return (
    <div
      ref={container}
      className="relative flex min-h-0 min-w-0 flex-1 flex-col"
      onPointerEnter={!inspector ? () => void loadInspector().then(setInspector).catch(() => {}) : undefined}
      onKeyDown={(event) => {
        if (event.key === 'Escape') clearSelection();
      }}
    >
      <div
        className={`relative min-h-0 flex-1 phone:aspect-[1/1.2] phone:flex-none ${!scatter && (!ready || validRows.length > 0) ? 'phone:pointer-events-none phone:invisible phone:absolute phone:h-px phone:w-full phone:aspect-auto' : ''}`}
        ref={ref}
      >
        {ready &&
          (validRows.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2.5">
              <strong className="text-[17px] font-medium">No models to display</strong>
              <span className="m-0 text-[12px] text-fg-2">
                Select a model with measurements for this view.
              </span>
            </div>
          ) : prepared.scatter && scatterGeo ? (
            <div className="absolute inset-0 overflow-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
              <svg
                className="absolute inset-0 block size-full font-sans [&_g[role=button]:focus]:[outline:none]"
                style={{ width }}
                viewBox={`0 0 ${width} ${height}`}
                role="group"
                aria-label={`${metrics[view.metric].label} versus ${scoreLabels[score]}`}
                onClick={closeOnBackground}
              >
                <title>{view.label}{pricingContext ? ', estimated subscription pricing' : ', Artificial Analysis benchmarks'}</title>
                <desc>{pricingContext?.join(' ') ?? 'Artificial Analysis benchmark data.'}</desc>
                {pricingContext && <metadata>{JSON.stringify({ pricing: pricingContext })}</metadata>}
                <rect className="chart-background" width={width} height={height} fill="var(--panel)" />
                <Scatter
                  rows={prepared.rows}
                  metric={view.metric}
                  scoreMetric={score}
                  linear={linear}
                  settings={settings}
                  width={width}
                  height={height}
                  interactions={interactions}
                  geometry={scatterGeo}
                />
              </svg>
            </div>
          ) : !prepared.scatter && !phone && BarView ? (
            <BarView
              rows={prepared.rows}
              view={view}
              settings={settings}
              width={width}
              height={height}
              interactions={interactions}
              pricingContext={pricingContext}
              onBackgroundClick={closeOnBackground}
            />
          ) : null)}
        {activeModel && Overlay && !(detailsBelow && pinned) && (
          <Overlay
            scatter={scatter}
            phone={phone}
            detailsBelow={false}
            activeModel={activeModel}
            pinned={pinned}
            metric={view.metric}
            labels={settings.labels}
            descending={settings.descending}
            width={width}
            height={height}
            scatterGeo={scatterGeo}
            container={container}
            pinOrigin={pinOrigin}
            onClose={clearSelection}
          />
        )}
      </div>
      {/* Narrow scatter plots have no free corner, so a pinned card sits below the plot instead of covering points. */}
      {detailsBelow && pinned && activeModel && Overlay && (
        <Overlay
          scatter={scatter}
          phone={phone}
          detailsBelow
          activeModel={activeModel}
          pinned={pinned}
          metric={view.metric}
          labels={settings.labels}
          descending={settings.descending}
          width={width}
          height={height}
          scatterGeo={scatterGeo}
          container={container}
          pinOrigin={pinOrigin}
          onClose={clearSelection}
        />
      )}
      {ready && validRows.length > 0 && !scatter && phone && RankingComponent && (
        <div className="hidden phone:block">
          {!prepared.scatter && <RankingComponent rows={prepared.rows} metric={view.metric} grouped={settings.grouped}
            descending={chartDescending(view.metric, true, settings.descending)} interactions={interactions}
            logarithmic={false} />}
        </div>
      )}
      {showLegend && Legend && (
        <Legend rows={prepared.rows} metric={view.metric} interactions={interactions} />
      )}
    </div>
  );
});
