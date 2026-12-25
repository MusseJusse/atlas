import { useCallback, useMemo, useRef, useState } from 'preact/hooks';
import type { MouseEvent } from 'react';
import { memo } from './preact-lite';
import { resolveChartInteraction } from './chart-interactions';
import { useChartSize } from './useChartSize';
import { useHydrated } from './useHydrated';
import type { Model } from './data/schema';
import { metrics, resolveView, type View } from './chart-definitions';
import { chartDescending, type Settings } from './state';
import { Scatter } from './charts/Scatter';
import { ScatterLegend } from './charts/ScatterLegend';
import { measureRows, measureScatterRows, scatterGeometry } from './charts/scatter-geometry';
import { barPlotModule, inspectorModule, rankingModule } from './charts/lazy-views';
import { useLazyModule } from './lazy';
import type { Interactions } from './charts/interactions';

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
}) {
  const ready = useHydrated();
  const { scatter, linear } = resolveView(view, settings);
  const { ref, width, height } = useChartSize(ready && (scatter || !phone));
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  // Chart-local hover highlight (scatter end labels & ranking rows) stays isolated from App/Sidebar.
  const [localHighlighted, setLocalHighlighted] = useState<string | null>(null);
  const [prevViewId, setPrevViewId] = useState(view.id);
  const [barPlot] = useLazyModule(barPlotModule, !scatter && !phone);
  const [rankingMod] = useLazyModule(rankingModule, !scatter && phone);

  if (prevViewId !== view.id) {
    setPrevViewId(view.id);
    setHoveredId(null);
    setPinnedId(null);
    setLocalHighlighted(null);
  }

  const prepared = useMemo(
    () =>
      scatter
        ? { scatter: true, rows: measureScatterRows(rows, view.metric, linear) } as const
        : { scatter: false, rows: measureRows(rows, view.metric) } as const,
    [rows, view.metric, scatter, linear],
  );
  const validRows = prepared.rows;

  const scatterGeo = useMemo(
    () => (prepared.scatter && validRows.length > 0 ? scatterGeometry(prepared.rows, view.metric, width, height, settings.labels, linear, settings.frontier) : null),
    [prepared, validRows.length, view.metric, width, height, settings.labels, linear, settings.frontier],
  );

  const validFamilies = useMemo(() => new Set(validRows.map((row) => row.family)), [validRows]);
  const { pinned, activeModel } = resolveChartInteraction(validRows, pinnedId, hoveredId);
  const [inspector, warmInspector] = useLazyModule(inspectorModule, activeModel);
  const effectiveHighlight = localHighlighted ?? highlighted;
  const resolvedHighlight = effectiveHighlight && validFamilies.has(effectiveHighlight) ? effectiveHighlight : null;

  // Gate hover suppression on the *resolved* pin so filtering out a pinned model never locks hover.
  const resolvedPinnedRef = useRef(pinned);
  resolvedPinnedRef.current = pinned;

  const handleHover = useCallback((model: Model | null) => {
    // Always allow clearing stale hover state on mouseleave even while pinned, so later background clicks dismiss cleanly.
    if (model === null) setHoveredId(null);
    else if (resolvedPinnedRef.current === null) setHoveredId(model.id);
  }, []);

  const handleTogglePin = useCallback((model: Model) => {
    setHoveredId(null);
    setPinnedId((previous) => (previous === model.id ? null : model.id));
  }, []);

  const interactions = useMemo<Interactions>(
    () => ({
      pinned,
      activeModel,
      highlighted: resolvedHighlight,
      hover: handleHover,
      togglePin: handleTogglePin,
      highlight: setLocalHighlighted,
    }),
    [pinned, activeModel, resolvedHighlight, handleHover, handleTogglePin],
  );

  const container = useRef<HTMLDivElement>(null);
  const detailsBelow = scatter && ready && (phone || (settings.labels && scatterGeo?.stacked === true));
  // The point, label, or legend button that pinned the card, so closing it returns focus to that exact control.
  const pinOrigin = useRef<HTMLElement | SVGElement | null>(null);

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
    const origin = resolvedPinnedRef.current && pinOrigin.current?.isConnected ? pinOrigin.current : null;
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
  const subscription = view.metric === 'cost' && settings.pricingMode === 'subscription';
  const cardBelow = detailsBelow && pinned !== null;
  // A phone ranking shows its card inside the expanded row instead.
  const card = (scatter || !phone) && activeModel && Overlay && (
    <Overlay
      detailsBelow={cardBelow}
      activeModel={activeModel}
      pinned={pinned}
      rows={validRows}
      mode={view.mode}
      metric={view.metric}
      subscription={subscription}
      descending={settings.descending}
      width={width}
      height={height}
      scatterGeo={scatterGeo}
      container={container}
      pinOrigin={pinOrigin}
      onClose={clearSelection}
    />
  );

  return (
    <div
      ref={container}
      className="chart-wrap"
      onPointerEnter={warmInspector}
      onKeyDown={(event) => {
        if (event.key === 'Escape') clearSelection();
      }}
    >
      <div
        className={!scatter && (!ready || validRows.length > 0) ? 'chart-stage chart-stage-bar' : 'chart-stage'}
        ref={ref}
      >
        {ready &&
          (validRows.length === 0 ? (
            <div className="chart-empty">
              <strong>No models to display</strong>
              <span>Select a model with measurements for this view.</span>
            </div>
          ) : prepared.scatter && scatterGeo ? (
            <div className="chart-frame">
              <svg
                className="chart-svg"
                style={{ width }}
                viewBox={`0 0 ${width} ${height}`}
                role="group"
                aria-label={`${metrics[view.metric].label} versus ${metrics.intelligence.label}`}
                onClick={closeOnBackground}
              >
                <title>{view.label}{pricingContext ? ', estimated subscription pricing' : ', Artificial Analysis benchmarks'}</title>
                <desc>{pricingContext?.join(' ') ?? 'Artificial Analysis benchmark data.'}</desc>
                {pricingContext && <metadata>{JSON.stringify({ pricing: pricingContext })}</metadata>}
                <rect className="chart-background" width={width} height={height} fill="var(--panel)" />
                <Scatter
                  metric={view.metric}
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
        {!cardBelow && card}
      </div>
      {/* Narrow scatter plots have no free corner, so a pinned card sits below the plot instead of covering points. */}
      {cardBelow && card}
      {ready && validRows.length > 0 && !prepared.scatter && phone && RankingComponent && (
        <RankingComponent rows={prepared.rows} metric={view.metric} grouped={settings.grouped}
          descending={chartDescending(view.metric, true, settings.descending)} subscription={subscription} interactions={interactions} />
      )}
      {ready && scatterGeo && (
        <ScatterLegend
          geometry={scatterGeo}
          metric={view.metric}
          linear={linear}
          labels={settings.labels}
          subscription={settings.pricingMode === 'subscription'}
          interactions={interactions}
        />
      )}
    </div>
  );
});
