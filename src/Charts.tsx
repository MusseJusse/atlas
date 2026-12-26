import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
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
import { ScatterTouchDock } from './charts/ScatterTouchDock';
import { measureRows, measureScatterRows, scatterGeometry, type ScatterRow } from './charts/scatter-geometry';
import { barPlotModule, inspectorModule, rankingModule } from './charts/lazy-views';
import { useLazyModule } from './lazy';
import type { Interactions } from './charts/interactions';
import { hapticEngage, hapticTick } from './charts/haptics';
import {
  classifyTouchMove,
  nearbyCluster,
  snapTouchPoint,
  TOUCH_CLUSTER_RADIUS,
  TOUCH_GHOST_MS,
  TOUCH_HOLD_MS,
  TOUCH_TAP_RADIUS,
  type ScatterPoint,
  type TouchDirection,
} from './charts/touch-scrub';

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
  const [scrubbing, setScrubbing] = useState(false);
  const [lockedClusterIds, setLockedClusterIds] = useState<string[] | null>(null);
  // Chart-local hover highlight (scatter end labels & ranking rows) stays isolated from App/Sidebar.
  const [localHighlighted, setLocalHighlighted] = useState<string | null>(null);
  const [prevViewId, setPrevViewId] = useState(view.id);
  const [barPlot] = useLazyModule(barPlotModule, !scatter && !phone);
  const [rankingMod] = useLazyModule(rankingModule, !scatter && phone);

  // The point, label, or legend button that pinned the card, so closing it returns focus to that exact control.
  const pinOrigin = useRef<HTMLElement | SVGElement | null>(null);

  if (prevViewId !== view.id) {
    setPrevViewId(view.id);
    pinOrigin.current = null;
    setHoveredId(null);
    setPinnedId(null);
    setScrubbing(false);
    setLockedClusterIds(null);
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
  const activeModelRef = useRef(activeModel);
  activeModelRef.current = activeModel;
  const lastTouchEndRef = useRef(-Infinity);
  const scatterSvgRef = useRef<SVGSVGElement>(null);

  const activeFamilyRows = useMemo<readonly ScatterRow[]>(() => {
    if (!scatterGeo || !activeModel) return [];
    return scatterGeo.series.find((entry) => entry.family === activeModel.family)?.rows ?? [];
  }, [scatterGeo, activeModel]);

  const overlapCluster = useMemo<readonly ScatterPoint[]>(() => {
    if (!scatterGeo || !activeModel) return [];
    const byId = new Map(scatterGeo.points.map((point) => [point.row.id, point]));
    if (lockedClusterIds) {
      const resolved = lockedClusterIds
        .map((id) => byId.get(id))
        .filter((point): point is ScatterPoint => point !== undefined);
      if (resolved.length > 1 && resolved.some((point) => point.row.family === activeModel.family)) {
        return resolved;
      }
    }
    const anchor = byId.get(activeModel.id);
    return anchor ? nearbyCluster(scatterGeo.points, anchor, TOUCH_CLUSTER_RADIUS) : [];
  }, [scatterGeo, activeModel, lockedClusterIds]);

  const overlapClusterRef = useRef(overlapCluster);
  overlapClusterRef.current = overlapCluster;

  const handleHover = useCallback((model: Model | null) => {
    // Always allow clearing stale hover state on mouseleave even while pinned, so later background clicks dismiss cleanly.
    if (model === null) setHoveredId(null);
    else if (resolvedPinnedRef.current === null) setHoveredId(model.id);
  }, []);

  const handleTogglePin = useCallback((model: Model) => {
    if (resolvedPinnedRef.current?.id === model.id) pinOrigin.current = null;
    setHoveredId(null);
    setLockedClusterIds(null);
    setLocalHighlighted(null);
    setPinnedId((previous) => (previous === model.id ? null : model.id));
  }, []);

  const handleSelectEffort = useCallback((row: ScatterRow, viaTouch: boolean) => {
    setHoveredId(null);
    setLockedClusterIds(null);
    setLocalHighlighted(null);
    setPinnedId(row.id);
    if (viaTouch) hapticTick();
  }, []);

  const handleCycleCluster = useCallback(() => {
    const cluster = overlapClusterRef.current;
    const current = activeModelRef.current;
    if (cluster.length < 2 || !current) return;
    const index = cluster.findIndex((point) => point.row.family === current.family);
    const next = cluster[(index + 1) % cluster.length]!;
    setLockedClusterIds(cluster.map((point) => point.row.id));
    setHoveredId(null);
    setLocalHighlighted(null);
    setPinnedId(next.row.id);
    hapticTick();
  }, []);

  const scatterGeoRef = useRef(scatterGeo);
  scatterGeoRef.current = scatterGeo;
  const sizeRef = useRef({ width, height });
  sizeRef.current = { width, height };

  const hasScatterPlot = Boolean(ready && prepared.scatter && scatterGeo && validRows.length > 0);

  // Native touch scrubbing on the scatter SVG: preserves vertical page scroll on vertical swipes,
  // engages 2D scrubbing on horizontal/diagonal drags or a short press-and-hold, and snaps with haptics.
  useEffect(() => {
    const svg = scatterSvgRef.current;
    if (!svg || !hasScatterPlot) return;

    let state: TouchDirection | 'idle' = 'idle';
    let startX = 0;
    let startY = 0;
    let lastClientX = 0;
    let lastClientY = 0;
    let svgRect = svg.getBoundingClientRect();
    let holdTimer: ReturnType<typeof setTimeout> | null = null;
    let rafId = 0;
    let pendingPoint: { x: number; y: number } | null = null;
    let scrubbedId: string | null = null;

    const toSvgCoords = (clientX: number, clientY: number) => {
      if (svgRect.width <= 0 || svgRect.height <= 0) svgRect = svg.getBoundingClientRect();
      if (svgRect.width <= 0 || svgRect.height <= 0) return null;
      const { width: svgW, height: svgH } = sizeRef.current;
      return {
        x: ((clientX - svgRect.left) * svgW) / svgRect.width,
        y: ((clientY - svgRect.top) * svgH) / svgRect.height,
      };
    };

    const clearTimers = () => {
      if (holdTimer !== null) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      pendingPoint = null;
    };

    const snapScrubAt = (clientX: number, clientY: number, initial: boolean) => {
      const geo = scatterGeoRef.current;
      if (!geo || geo.points.length === 0) return;
      const coords = toSvgCoords(clientX, clientY);
      if (!coords) return;
      const hit = snapTouchPoint(geo.points, coords.x, coords.y, scrubbedId, Infinity);
      if (!hit) return;
      if (initial || hit.row.id !== scrubbedId) {
        scrubbedId = hit.row.id;
        setHoveredId(hit.row.id);
        if (initial) hapticEngage();
        else hapticTick();
      }
    };

    const enterScrub = (clientX: number, clientY: number) => {
      state = 'scrubbing';
      scrubbedId = activeModelRef.current?.id ?? null;
      pinOrigin.current = null;
      setScrubbing(true);
      setPinnedId(null);
      setLockedClusterIds(null);
      setLocalHighlighted(null);
      snapScrubAt(clientX, clientY, true);
    };

    const onTouchStart = (event: TouchEvent) => {
      clearTimers();
      if (event.touches.length !== 1) {
        if (state === 'scrubbing') {
          setScrubbing(false);
          setHoveredId(null);
        }
        state = 'idle';
        return;
      }
      const touch = event.touches[0]!;
      svgRect = svg.getBoundingClientRect();
      startX = touch.clientX;
      startY = touch.clientY;
      lastClientX = startX;
      lastClientY = startY;
      state = 'pending';
      holdTimer = setTimeout(() => {
        holdTimer = null;
        if (state === 'pending') enterScrub(lastClientX, lastClientY);
      }, TOUCH_HOLD_MS);
    };

    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        clearTimers();
        if (state === 'scrubbing') {
          setScrubbing(false);
          setHoveredId(null);
        }
        state = 'idle';
        return;
      }
      const touch = event.touches[0]!;
      lastClientX = touch.clientX;
      lastClientY = touch.clientY;

      if (state === 'scrolling' || state === 'idle') return;

      if (state === 'pending') {
        const direction = classifyTouchMove(touch.clientX - startX, touch.clientY - startY);
        if (direction === 'pending') return;
        clearTimers();
        if (direction === 'scrolling') {
          state = 'scrolling';
          return;
        }
        if (event.cancelable) event.preventDefault();
        enterScrub(touch.clientX, touch.clientY);
        return;
      }

      if (event.cancelable) event.preventDefault();
      pendingPoint = { x: touch.clientX, y: touch.clientY };
      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          const target = pendingPoint;
          pendingPoint = null;
          if (target && state === 'scrubbing') snapScrubAt(target.x, target.y, false);
        });
      }
    };

    const onTouchEnd = (event: TouchEvent) => {
      clearTimers();
      const touch = event.changedTouches[0];
      const endX = touch ? touch.clientX : lastClientX;
      const endY = touch ? touch.clientY : lastClientY;

      if (state === 'scrubbing') {
        if (event.cancelable) event.preventDefault();
        lastTouchEndRef.current = performance.now();
        snapScrubAt(endX, endY, false);
        const committedId = scrubbedId;
        state = 'idle';
        scrubbedId = null;
        setScrubbing(false);
        setHoveredId(null);
        setLockedClusterIds(null);
        setLocalHighlighted(null);
        if (committedId) setPinnedId(committedId);
        return;
      }

      if (state === 'pending') {
        state = 'idle';
        const geo = scatterGeoRef.current;
        const coords = toSvgCoords(endX, endY);
        if (!geo || !coords) return;
        const hit = snapTouchPoint(geo.points, coords.x, coords.y, null, TOUCH_TAP_RADIUS);
        const currentPinned = resolvedPinnedRef.current;

        if (hit) {
          if (event.cancelable) event.preventDefault();
          lastTouchEndRef.current = performance.now();
          if (currentPinned) {
            const pinnedPoint = geo.points.find((point) => point.row.id === currentPinned.id);
            const cluster = overlapClusterRef.current;
            if (
              pinnedPoint
              && cluster.length > 1
              && Math.hypot(coords.x - pinnedPoint.x, coords.y - pinnedPoint.y) <= TOUCH_CLUSTER_RADIUS + 8
            ) {
              const index = cluster.findIndex((point) => point.row.family === currentPinned.family);
              const next = cluster[(index + 1) % cluster.length]!;
              setLockedClusterIds(cluster.map((point) => point.row.id));
              setHoveredId(null);
              setLocalHighlighted(null);
              setPinnedId(next.row.id);
              hapticTick();
              return;
            }
            if (currentPinned.id === hit.row.id) {
              pinOrigin.current = null;
              setPinnedId(null);
              setHoveredId(null);
              setLockedClusterIds(null);
              setLocalHighlighted(null);
              return;
            }
          }
          setHoveredId(null);
          setLockedClusterIds(null);
          setLocalHighlighted(null);
          setPinnedId(hit.row.id);
          hapticEngage();
        } else if (currentPinned) {
          if (event.cancelable) event.preventDefault();
          lastTouchEndRef.current = performance.now();
          pinOrigin.current = null;
          setPinnedId(null);
          setHoveredId(null);
          setLockedClusterIds(null);
          setLocalHighlighted(null);
        }
        return;
      }

      state = 'idle';
    };

    const onTouchCancel = () => {
      clearTimers();
      if (state === 'scrubbing') {
        setScrubbing(false);
        setHoveredId(null);
      }
      state = 'idle';
      scrubbedId = null;
    };

    svg.addEventListener('touchstart', onTouchStart, { passive: true });
    svg.addEventListener('touchmove', onTouchMove, { passive: false });
    svg.addEventListener('touchend', onTouchEnd, { passive: false });
    svg.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      clearTimers();
      svg.removeEventListener('touchstart', onTouchStart);
      svg.removeEventListener('touchmove', onTouchMove);
      svg.removeEventListener('touchend', onTouchEnd);
      svg.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [hasScatterPlot]);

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
  const touchDock = Boolean(scatter && ready && phone && validRows.length > 0);
  const touchDockRef = useRef(touchDock);
  touchDockRef.current = touchDock;
  const detailsBelow = scatter && ready && !phone && settings.labels && scatterGeo?.stacked === true;

  const closeOnBackground = useCallback((event: MouseEvent<SVGSVGElement>) => {
    if (performance.now() - lastTouchEndRef.current < TOUCH_GHOST_MS) return;
    if (
      event.target instanceof SVGRectElement &&
      event.target.classList.contains('chart-background')
    ) {
      pinOrigin.current = null;
      setPinnedId(null);
      setHoveredId(null);
      setLockedClusterIds(null);
      setLocalHighlighted(null);
    }
  }, []);

  const clearSelection = useCallback(() => {
    // Keep keyboard users in the chart when removing the inspector's focused control:
    // the pinned plot point, or the pressed configuration in a phone ranking.
    const origin = resolvedPinnedRef.current && pinOrigin.current?.isConnected ? pinOrigin.current : null;
    pinOrigin.current = null;
    const trigger = origin ?? container.current?.querySelector<HTMLElement | SVGGElement>('g[aria-pressed="true"], .ranking-configurations button[aria-pressed="true"]');
    if (origin || !touchDockRef.current) {
      trigger?.focus({ preventScroll: true });
      // A card below the plot or a score row off-screen may have scrolled away, so bring it back clear of the sticky bar.
      if (detailsBelow || origin?.classList.contains('score-row')) trigger?.scrollIntoView({ block: 'center' });
    }
    setPinnedId(null);
    setHoveredId(null);
    setLockedClusterIds(null);
    setLocalHighlighted(null);
  }, [detailsBelow]);

  const BarView = barPlot?.BarChartView;
  const RankingComponent = rankingMod?.Ranking;
  const Overlay = inspector?.InspectorOverlay;
  const DetailsSheet = inspector?.ConfigurationDetailsSheet;
  const subscription = view.metric === 'cost' && settings.pricingMode === 'subscription';
  const cardBelow = detailsBelow && pinned !== null;
  // Phones show scatter details in the fixed-height top dock; phone rankings show details inside the expanded row.
  const card = !touchDock && (scatter || !phone) && activeModel && Overlay && (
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
      {touchDock && (
        <ScatterTouchDock
          activeModel={activeModel}
          pinned={pinned}
          scrubbing={scrubbing}
          rows={validRows}
          metric={view.metric}
          linear={linear}
          labels={settings.labels}
          subscription={subscription}
          familyRows={activeFamilyRows}
          overlapCluster={overlapCluster}
          container={container}
          pinOrigin={pinOrigin}
          DetailsSheet={DetailsSheet}
          warmInspector={warmInspector}
          onSelectEffort={handleSelectEffort}
          onCycleCluster={handleCycleCluster}
          onClose={clearSelection}
        />
      )}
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
                ref={scatterSvgRef}
                className="chart-svg chart-svg-scatter"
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
                  phone={phone}
                  metric={view.metric}
                  settings={settings}
                  width={width}
                  height={height}
                  interactions={interactions}
                  geometry={scatterGeo}
                  scrubbing={scrubbing}
                  lastTouchEndRef={lastTouchEndRef}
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
          hideKey={touchDock}
          interactions={interactions}
        />
      )}
    </div>
  );
});
