import { useCallback, useEffect, useMemo, useRef } from 'preact/hooks';
import type { MouseEvent } from 'react';
import { memo } from '../preact-lite';
import { taskCostLabel } from '../pricing-store';
import { modelColor } from '../model-presentation';
import { formatTick, formatModelValue } from '../formatModel';
import { scoreLabels, metrics, type Metric, type ScoreMetric } from '../chart-definitions';
import type { Settings } from '../state';
import { isActiveEndpoint, nearestPoint, pinHandlers, type Interactions } from './interactions';
import { scatterGeometry, scoreHeaderHeight, type ScatterGeometry, type ScatterRow } from './scatter-geometry';

const ScatterGrid = memo(function ScatterGrid({
  top,
  left,
  right,
  bottom,
  x,
  y,
  logTicks,
  metric,
  frontierEnabled,
  frontierPath,
}: {
  top: number;
  left: number;
  right: number;
  bottom: number;
  x: ScatterGeometry['x'];
  y: ScatterGeometry['y'];
  logTicks: number[];
  metric: Metric;
  frontierEnabled: boolean;
  frontierPath: string;
}) {
  const yTicks = useMemo(() => y.ticks(6), [y]);
  return (
    <>
      {yTicks.map((tick) => (
        <g key={tick} transform={`translate(0,${y(tick)})`}>
          <line x1={left} x2={right} stroke="var(--grid)" strokeWidth="0.85" />
          <text x={left - 17} y={4} textAnchor="end" fill="var(--fg-3)" fontSize="12">
            {tick}
          </text>
        </g>
      ))}
      {logTicks.map((tick) => (
        <g key={tick} transform={`translate(${x(tick)},${bottom})`}>
          <line y1={top - bottom} stroke="var(--grid)" strokeWidth="0.75" />
          <line y2={5} stroke="var(--line-2)" />
          <text y={26} textAnchor="middle" fill="var(--fg-3)" fontSize="12">
            {formatTick(tick, metric)}
          </text>
        </g>
      ))}
      <line x1={left} x2={right} y1={bottom} y2={bottom} stroke="var(--line-2)" />
      {frontierEnabled && (
        <path
          d={frontierPath}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="1.8"
          strokeDasharray="6 5"
          opacity="0.65"
          pointerEvents="none"
        />
      )}
    </>
  );
});

type SeriesEntry = ScatterGeometry['series'][number];

const ScatterSeriesGroup = memo(function ScatterSeriesGroup({
  series,
  pathD,
  x,
  y,
  metric,
  scoreMetric,
  frontierEnabled,
  frontierIds,
  onFrontierFamily,
  isActiveSeries,
  activePointId,
  pinnedPointId,
  onPointMove,
  onPointLeave,
  onPointFocus,
  onPointBlur,
  onPointClick,
  onTogglePin,
}: {
  series: SeriesEntry;
  pathD: string;
  x: ScatterGeometry['x'];
  y: ScatterGeometry['y'];
  metric: Metric;
  scoreMetric: ScoreMetric;
  frontierEnabled: boolean;
  frontierIds: Set<string>;
  onFrontierFamily: boolean;
  isActiveSeries: boolean;
  activePointId: string | null;
  pinnedPointId: string | null;
  onPointMove: (event: MouseEvent<SVGGElement>, fallback: ScatterRow) => void;
  onPointLeave: () => void;
  onPointFocus: (model: ScatterRow) => void;
  onPointBlur: () => void;
  onPointClick: (event: MouseEvent<SVGGElement>, fallback: ScatterRow) => void;
  onTogglePin: (model: ScatterRow) => void;
}) {
  const strokeColor = modelColor(series.rows[0]!);
  return (
    <g
      data-series-family={series.family}
      data-series-active={isActiveSeries ? 'true' : undefined}
      className="scatter-series"
    >
      <path
        d={pathD}
        fill="none"
        stroke={strokeColor}
        strokeWidth="2.25"
        opacity={frontierEnabled ? (onFrontierFamily ? 0.25 : 0.08) : 0.78}
      />
      {series.rows.map((model) => {
        const endpoint = model === series.rows.at(-1);
        const onFrontier = frontierIds.has(model.id);
        const active = activePointId === model.id;
        const color = modelColor(model);
        const cx = x(model.value);
        const cy = y(model.score);
        return (
          <g
            key={model.id}
            role="button"
            tabindex={0}
            aria-label={`${model.codingAgent?.configuration ?? `${model.name}, ${model.effortLabel}`}, ${metric === 'cost' ? taskCostLabel(model) : metrics[metric].label} ${formatModelValue(model, metric)}, ${scoreLabels[scoreMetric]} ${model.score.toFixed(2)}`}
            aria-pressed={pinnedPointId === model.id}
            className="scatter-pt"
            opacity={frontierEnabled && !onFrontier && !isActiveSeries ? 0.15 : 1}
            data-point={model.id}
            onMouseMove={(event) => onPointMove(event, model)}
            onMouseLeave={onPointLeave}
            onFocus={() => onPointFocus(model)}
            onBlur={onPointBlur}
            {...pinHandlers(model, onTogglePin)}
            onClick={(event) => onPointClick(event, model)}
          >
            <circle cx={cx} cy={cy} r={13} fill="transparent" />
            {active && (
              <circle
                cx={cx}
                cy={cy}
                r={10}
                fill="none"
                stroke={color}
                opacity={0.5}
              />
            )}
            <circle
              cx={cx}
              cy={cy}
              r={endpoint ? 6.7 : 4.2}
              fill={endpoint ? color : 'var(--panel)'}
              stroke={onFrontier && frontierEnabled ? 'var(--accent)' : endpoint ? 'var(--panel)' : color}
              strokeWidth={endpoint ? 1.7 : 2.2}
            />
          </g>
        );
      })}
    </g>
  );
});

export const Scatter = memo(function Scatter({
  rows,
  metric,
  scoreMetric = 'intelligence',
  linear,
  settings,
  width,
  height,
  interactions,
  geometry: providedGeometry,
}: {
  rows: ScatterRow[];
  metric: Metric;
  scoreMetric?: ScoreMetric;
  linear: boolean;
  settings: Settings;
  width: number;
  height: number;
  interactions: Interactions;
  geometry?: ScatterGeometry;
}) {
  const fallbackGeometry = useMemo(
    () => (providedGeometry ? null : scatterGeometry(rows, metric, width, height, settings.labels, linear, settings.frontier)),
    [providedGeometry, rows, metric, width, height, settings.labels, linear, settings.frontier],
  );
  const geometry = providedGeometry ?? fallbackGeometry!;
  const {
    left,
    right,
    top,
    bottom,
    x,
    y,
    frontier,
    frontierIds,
    frontierFamilies,
    series,
    points,
    labels,
    rowHeight,
    connectors,
    logTicks,
    path,
  } = geometry;

  const { activeModel, pinned, hover, togglePin } = interactions;
  const activeFamily = activeModel?.family ?? interactions.highlighted;
  const guide = activeModel
    ? {
        x: x(activeModel[metric]!),
        y: y(activeModel[scoreMetric]!),
        color: modelColor(activeModel),
      }
    : null;

  const frontierPath = useMemo(() => path(frontier), [path, frontier]);
  const seriesPaths = useMemo(() => series.map((entry) => path(entry.rows)), [path, series]);

  // Cache SVG bounding rect across mousemove events to avoid per-pixel getScreenCTM() layout reads.
  const svgRectRef = useRef<{ svg: SVGSVGElement; rect: DOMRect } | null>(null);
  const hoverRafRef = useRef(0);
  const pendingHoverRef = useRef<ScatterRow | null | undefined>(undefined);
  const lastHoveredIdRef = useRef<string | null>(null);
  // Keep hover dedupe ref synced when selection is externally cleared (e.g. Escape, Close, or background click).
  if (activeModel === null && pendingHoverRef.current === undefined) {
    lastHoveredIdRef.current = null;
  }
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const sizeRef = useRef({ width, height });
  sizeRef.current = { width, height };
  const hoverRef = useRef(hover);
  hoverRef.current = hover;

  useEffect(() => {
    svgRectRef.current = null;
  }, [width, height]);

  useEffect(() => {
    const invalidate = () => { svgRectRef.current = null; };
    window.addEventListener('scroll', invalidate, { passive: true });
    return () => {
      window.removeEventListener('scroll', invalidate);
      if (hoverRafRef.current) cancelAnimationFrame(hoverRafRef.current);
    };
  }, []);

  const resolvePointAt = useCallback((event: MouseEvent<SVGGElement>, fallback: ScatterRow, freshRect: boolean) => {
    const svg = event.currentTarget.ownerSVGElement;
    if (!svg) return fallback;
    let rect: DOMRect;
    if (!freshRect && svgRectRef.current && svgRectRef.current.svg === svg) {
      rect = svgRectRef.current.rect;
    } else {
      rect = svg.getBoundingClientRect();
      svgRectRef.current = { svg, rect };
    }
    if (rect.width <= 0 || rect.height <= 0) return fallback;
    const { width: svgW, height: svgH } = sizeRef.current;
    const pointX = ((event.clientX - rect.left) * svgW) / rect.width;
    const pointY = ((event.clientY - rect.top) * svgH) / rect.height;
    return nearestPoint(pointsRef.current, pointX, pointY, 13)?.row ?? fallback;
  }, []);

  const scheduleHover = useCallback((next: ScatterRow | null) => {
    const nextId = next?.id ?? null;
    if (nextId === lastHoveredIdRef.current) return;
    lastHoveredIdRef.current = nextId;
    pendingHoverRef.current = next;
    if (hoverRafRef.current) return;
    hoverRafRef.current = requestAnimationFrame(() => {
      hoverRafRef.current = 0;
      const target = pendingHoverRef.current;
      pendingHoverRef.current = undefined;
      if (target !== undefined) hoverRef.current(target);
    });
  }, []);

  const handlePointMove = useCallback(
    (event: MouseEvent<SVGGElement>, fallback: ScatterRow) => {
      if (pinnedRef.current) return;
      const nearest = resolvePointAt(event, fallback, false);
      scheduleHover(nearest);
    },
    [resolvePointAt, scheduleHover],
  );

  const handlePointLeave = useCallback(() => {
    svgRectRef.current = null;
    // Always clear hover state on pointer leave, even while pinned, so later dismissal doesn't revive a ghost preview.
    if (pinnedRef.current) {
      lastHoveredIdRef.current = null;
      hoverRef.current(null);
      return;
    }
    scheduleHover(null);
  }, [scheduleHover]);

  const handlePointFocus = useCallback((model: ScatterRow) => {
    if (pinnedRef.current) return;
    lastHoveredIdRef.current = model.id;
    hoverRef.current(model);
  }, []);

  const handlePointBlur = useCallback(() => {
    lastHoveredIdRef.current = null;
    hoverRef.current(null);
  }, []);

  const handlePointClick = useCallback(
    (event: MouseEvent<SVGGElement>, fallback: ScatterRow) => {
      const nearest = resolvePointAt(event, fallback, true);
      togglePin(nearest);
      if (nearest.id !== fallback.id)
        event.currentTarget.ownerSVGElement?.querySelector<SVGGElement>(`[data-point="${CSS.escape(nearest.id)}"]`)?.focus({ preventScroll: true });
    },
    [resolvePointAt, togglePin],
  );

  return (
    <>
      <ScatterGrid
        top={top}
        left={left}
        right={right}
        bottom={bottom}
        x={x}
        y={y}
        logTicks={logTicks}
        metric={metric}
        frontierEnabled={settings.frontier}
        frontierPath={frontierPath}
      />
      {connectors && (
        <g fill="none" pointerEvents="none" aria-hidden="true">
          {labels.map((row, index) => (
            <path
              key={row.id}
              d={`M${x(row.value) + 8},${y(row.score)} H${right + 8} L${right + 58},${scoreHeaderHeight + (index + 0.5) * rowHeight} h12`}
              stroke={modelColor(row)}
              opacity={isActiveEndpoint(interactions, row)
                ? 1
                : activeFamily || (settings.frontier && !frontierFamilies.has(row.family)) ? 0.1 : 'var(--leader-opacity)'}
            />
          ))}
        </g>
      )}
      {guide && (
        <g
          stroke={guide.color}
          strokeWidth={1}
          strokeDasharray="6 4"
          pointerEvents="none"
          aria-hidden="true"
        >
          <line x1={left} x2={right} y1={guide.y} y2={guide.y} />
          <line x1={guide.x} x2={guide.x} y1={top} y2={bottom} />
        </g>
      )}
      <g className={activeFamily ? 'scatter-dimmed' : undefined}>
        {series.map((entry, index) => {
          const isActiveSeries = activeFamily === entry.family;
          return (
            <ScatterSeriesGroup
              key={entry.id}
              series={entry}
              pathD={seriesPaths[index]!}
              x={x}
              y={y}
              metric={metric}
              scoreMetric={scoreMetric}
              frontierEnabled={settings.frontier}
              frontierIds={frontierIds}
              onFrontierFamily={frontierFamilies.has(entry.family)}
              isActiveSeries={isActiveSeries}
              activePointId={isActiveSeries ? (activeModel?.id ?? null) : null}
              pinnedPointId={pinned?.family === entry.family ? pinned.id : null}
              onPointMove={handlePointMove}
              onPointLeave={handlePointLeave}
              onPointFocus={handlePointFocus}
              onPointBlur={handlePointBlur}
              onPointClick={handlePointClick}
              onTogglePin={togglePin}
            />
          );
        })}
      </g>
    </>
  );
});
