import { useCallback, useEffect, useMemo, useRef } from 'preact/hooks';
import type { MouseEvent, MutableRefObject } from 'react';
import { memo } from '../preact-lite';
import { taskCostLabel } from '../pricing-store';
import { modelColor } from '../model-presentation';
import { formatTick, formatModelValue } from '../formatModel';
import { metrics, type Metric } from '../chart-definitions';
import type { Settings } from '../state';
import { isActiveEndpoint, nearestPoint, pinHandlers, type Interactions } from './interactions';
import { scoreHeaderHeight, type ScatterGeometry, type ScatterRow } from './scatter-geometry';
import { scatterLabels } from './scatter-labels';
import { TOUCH_GHOST_MS } from './touch-scrub';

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
  return (
    <>
      {y.ticks(6).map((tick) => (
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
            aria-label={`${model.name}, ${model.effortLabel}, ${metric === 'cost' ? taskCostLabel(model) : metrics[metric].label} ${formatModelValue(model, metric)}, ${metrics.intelligence.label} ${model.score.toFixed(2)}`}
            aria-pressed={pinnedPointId === model.id}
            className="scatter-pt"
            opacity={frontierEnabled && !onFrontier && !isActiveSeries ? 0.15 : 1}
            data-point={model.id}
            data-active={active ? 'true' : undefined}
            onMouseMove={(event) => onPointMove(event, model)}
            onMouseLeave={onPointLeave}
            onFocus={() => onPointFocus(model)}
            onBlur={onPointBlur}
            {...pinHandlers(model, onTogglePin)}
            onClick={(event) => onPointClick(event, model)}
          >
            <circle cx={cx} cy={cy} r={13} fill="transparent" />
            <circle
              cx={cx}
              cy={cy}
              r={endpoint ? 6.7 : 4.2}
              fill={endpoint ? color : 'var(--panel)'}
              stroke={onFrontier ? 'var(--accent)' : endpoint ? 'var(--panel)' : color}
              strokeWidth={endpoint ? 1.7 : 2.2}
            />
          </g>
        );
      })}
    </g>
  );
});

export const Scatter = memo(function Scatter({
  phone,
  metric,
  settings,
  width,
  height,
  interactions,
  geometry,
  scrubbing = false,
  lastTouchEndRef,
}: {
  phone: boolean;
  metric: Metric;
  settings: Settings;
  width: number;
  height: number;
  interactions: Interactions;
  geometry: ScatterGeometry;
  scrubbing?: boolean;
  lastTouchEndRef?: MutableRefObject<number>;
}) {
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
  const mobileLabels = useMemo(() => phone ? scatterLabels(geometry, width) : [], [phone, geometry, width]);
  const showMobileLabels = mobileLabels.length > 0 && !activeFamily;
  const labelOpacity = (id: string) => settings.frontier && !frontierIds.has(id) ? 0.15 : 1;
  const activeSeries = activeModel ? series.find((entry) => entry.family === activeModel.family) : undefined;
  const activeIsEndpoint = Boolean(activeModel && activeSeries?.rows.at(-1)?.id === activeModel.id);
  const guide = activeModel
    ? {
        x: x(activeModel[metric]!),
        y: y(activeModel.intelligence!),
        color: modelColor(activeModel),
        onFrontier: frontierIds.has(activeModel.id),
      }
    : null;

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

  useEffect(() => () => cancelAnimationFrame(hoverRafRef.current), []);

  const resolvePointAt = useCallback((event: MouseEvent<SVGGElement>, fallback: ScatterRow) => {
    const svg = event.currentTarget.ownerSVGElement;
    if (!svg) return fallback;
    const rect = svg.getBoundingClientRect();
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

  const isGhostMouse = () =>
    lastTouchEndRef ? performance.now() - lastTouchEndRef.current < TOUCH_GHOST_MS : false;

  const handlePointMove = useCallback(
    (event: MouseEvent<SVGGElement>, fallback: ScatterRow) => {
      if (isGhostMouse() || pinnedRef.current) return;
      const nearest = resolvePointAt(event, fallback);
      scheduleHover(nearest);
    },
    [resolvePointAt, scheduleHover],
  );

  const handlePointLeave = useCallback(() => {
    if (isGhostMouse()) return;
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
      if (isGhostMouse()) return;
      const nearest = resolvePointAt(event, fallback);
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
        frontierPath={path(frontier)}
      />
      {/* Draw connectors behind the dots and outlined names above the series lines. */}
      {showMobileLabels && (
        <g fill="none" pointerEvents="none" aria-hidden="true" opacity="0.68">
          {mobileLabels.map(({ point, path }) => (
            <path key={point.row.id} d={path} stroke={modelColor(point.row)} opacity={labelOpacity(point.row.id)} />
          ))}
        </g>
      )}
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
          opacity={scrubbing ? 0.72 : 0.6}
          pointerEvents="none"
          aria-hidden="true"
        >
          <line x1={left} x2={right} y1={guide.y} y2={guide.y} />
          <line x1={guide.x} x2={guide.x} y1={top} y2={bottom} />
        </g>
      )}
      <g className={activeFamily ? 'scatter-dimmed' : undefined}>
        {series.map((entry) => {
          const isActiveSeries = activeFamily === entry.family;
          return (
            <ScatterSeriesGroup
              key={entry.family}
              series={entry}
              pathD={path(entry.rows)}
              x={x}
              y={y}
              metric={metric}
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
      {showMobileLabels && (
        <g pointerEvents="none" aria-hidden="true" fontSize="12" fontWeight="600" textAnchor="middle"
          stroke="var(--panel)" strokeWidth="4" strokeLinejoin="round" style={{ paintOrder: 'stroke' }}>
          {mobileLabels.map(({ point, name, x, y }) => (
            <text
              key={point.row.id}
              data-label-point={point.row.id}
              x={x}
              y={y + 4}
              fill={`color-mix(in srgb, ${modelColor(point.row)} 80%, var(--fg))`}
              opacity={labelOpacity(point.row.id)}
            >
              {name}
            </text>
          ))}
        </g>
      )}
      {guide && (
        <g className="scatter-active-marker" pointerEvents="none" aria-hidden="true">
          <circle
            className="scatter-active-halo"
            cx={guide.x}
            cy={guide.y}
            r={scrubbing ? 13 : 10}
            fill={guide.color}
            fillOpacity={scrubbing ? 0.15 : 0.08}
            stroke={guide.color}
            strokeWidth={scrubbing ? 1.5 : 1.1}
            strokeOpacity={scrubbing ? 0.65 : 0.5}
          />
          <circle
            cx={guide.x}
            cy={guide.y}
            r={activeIsEndpoint ? 6.7 : 4.6}
            fill={activeIsEndpoint ? guide.color : 'var(--panel)'}
            stroke={guide.onFrontier ? 'var(--accent)' : activeIsEndpoint ? 'var(--panel)' : guide.color}
            strokeWidth={activeIsEndpoint ? 1.7 : 2.3}
          />
        </g>
      )}
    </>
  );
});
