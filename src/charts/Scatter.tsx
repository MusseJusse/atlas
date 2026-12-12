import { memo, useCallback, useEffect, useMemo, useRef, type MouseEvent } from 'react';
import { taskCostLabel } from './PricingDetails';
import { SvgLogo } from '../Logo';
import { legendTint, modelColor, reasoningLevel, shortName } from '../model-presentation';
import { format } from '../formatModel';
import { scoreLabels, metrics, type Metric, type ScoreMetric } from '../chart-definitions';
import type { Settings } from '../state';
import { hitRadius, nearestPoint, pinHandlers, type Interactions } from './interactions';
import { captionWidth, scatterGeometry, scatterLabelGutter, type ScatterGeometry, type ScatterRow } from './geometry';

const ScatterGrid = memo(function ScatterGrid({
  left,
  right,
  top,
  bottom,
  x,
  y,
  logTicks,
  metric,
  frontierEnabled,
  frontierPath,
}: {
  left: number;
  right: number;
  top: number;
  bottom: number;
  x: ScatterGeometry['x'];
  y: ScatterGeometry['y'];
  logTicks: number[];
  metric: Metric;
  frontierEnabled: boolean;
  frontierPath: string;
}) {
  const yTicks = useMemo(() => y.ticks(bottom - top < 200 ? 3 : 6), [y, bottom, top]);
  return (
    <g pointerEvents="none">
      {yTicks.map((tick) => (
        <g key={tick} transform={`translate(0,${y(tick)})`}>
          <line x1={left} x2={right} stroke="var(--grid)" />
          <text x={left - 12} y={4} textAnchor="end" fill="var(--fg-3)" fontSize="12">
            {tick}
          </text>
        </g>
      ))}
      {logTicks.map((tick) => (
        <g key={tick} transform={`translate(${x(tick)},${bottom})`}>
          <line y2={top - bottom} stroke="var(--grid)" />
          <text y={26} textAnchor="middle" fill="var(--fg-3)" fontSize="12">
            {format(tick, metric, true)}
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
    </g>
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
      className="[&:has(:focus-visible)]:opacity-100"
    >
      <path
        d={pathD}
        fill="none"
        stroke={strokeColor}
        pointerEvents="none"
        strokeWidth="2.25"
        className="phone:stroke-[1.8]"
        opacity={frontierEnabled ? (onFrontierFamily ? 0.25 : 0.08) : 0.9}
      />
      {series.rows.map((model) => {
        const onFrontier = frontierIds.has(model.id);
        const color = modelColor(model);
        const cx = x(model.value);
        const cy = y(model.score);
        return (
          <g
            key={model.id}
            role="button"
            tabindex={0}
            aria-label={`${model.codingAgent?.configuration ?? `${model.name}, ${model.effortLabel}`}, ${metric === 'cost' ? taskCostLabel(model) : metrics[metric].label} ${format(model[metric] ?? null, metric)}, ${scoreLabels[scoreMetric]} ${format(model.score, 'intelligence')}`}
            aria-pressed={pinnedPointId === model.id}
            className="cursor-pointer focus-visible:[&>circle:last-child]:stroke-accent focus-visible:[&>circle:last-child]:stroke-[3] mobile:focus-visible:[outline:none]"
            opacity={frontierEnabled && !onFrontier && !isActiveSeries ? 0.15 : 1}
            data-point={model.id}
            onMouseMove={(event) => onPointMove(event, model)}
            onMouseLeave={onPointLeave}
            onFocus={() => onPointFocus(model)}
            onBlur={onPointBlur}
            {...pinHandlers(model, onTogglePin)}
            onClick={(event) => onPointClick(event, model)}
          >
            <circle cx={cx} cy={cy} r={hitRadius} fill="transparent" />
            <circle
              cx={cx}
              cy={cy}
              r={onFrontier && frontierEnabled ? 6 : 5}
              className={onFrontier && frontierEnabled ? undefined : 'phone:[r:4px] phone:stroke-[1.4]'}
              fill={color}
              stroke={onFrontier && frontierEnabled ? 'var(--accent)' : 'var(--panel)'}
              strokeWidth={onFrontier && frontierEnabled ? 1.5 : 1.8}
            />
          </g>
        );
      })}
    </g>
  );
});

type LabelEntry = ScatterGeometry['labels'][number];

const ScatterLabelItem = memo(function ScatterLabelItem({
  series,
  width,
  right,
  labelSpacing,
  metric,
  frontierDim,
  isActiveLabel,
  resting,
  pinned,
  onHover,
  onTogglePin,
}: {
  series: LabelEntry;
  width: number;
  right: number;
  labelSpacing: number;
  metric: Metric;
  frontierDim: boolean;
  isActiveLabel: boolean;
  resting: boolean;
  pinned: Interactions['pinned'];
  onHover: (model: ScatterRow | null) => void;
  onTogglePin: Interactions['togglePin'];
}) {
  const name = shortName(series.model);
  const apiSuffix = metric === 'cost' && series.model.taskPricing?.basis === 'api-fallback';
  // Fit the name, plus its "(API)" suffix, inside the gutter. A truncated name keeps a full-name tooltip.
  const compact = !series.model.codingAgent && labelSpacing < 18;
  const nameLimit = Math.max(6, Math.floor((width - right - 57 - (apiSuffix ? 32 : 0)) / (compact ? 6.6 : 7.6)));
  const labelName = name.length > nameLimit
    ? `${name.slice(0, nameLimit - 1).trimEnd()}…`
    : name;
  const color = modelColor(series.model);
  const target = pinned ?? series.model;
  const rowHeight = Math.min(labelSpacing, 32);
  return (
    <g
      data-label-family={series.model.family}
      data-label-active={isActiveLabel ? 'true' : undefined}
      className="cursor-pointer focus-visible:opacity-100 focus-visible:[&>rect:first-child]:stroke-accent focus-visible:[&>rect:first-child]:stroke-[3]"
      opacity={frontierDim ? 0.2 : 1}
      role="button"
      tabindex={0}
      aria-label={`Select ${series.model.codingAgent?.configuration ?? series.model.name}`}
      onMouseEnter={() => onHover(series.model)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(series.model)}
      onBlur={() => onHover(null)}
      aria-pressed={Boolean(pinned)}
      {...pinHandlers(target, onTogglePin)}
    >
      <rect
        x={right + 6}
        y={series.y - rowHeight / 2}
        width={width - right - 8}
        height={rowHeight}
        rx={6}
        fill={isActiveLabel || resting ? legendTint(series.model, isActiveLabel) : 'transparent'}
        className={isActiveLabel || resting ? undefined : '[g:hover>&]:fill-hover'}
      />
      {/* Dense rows shrink the logo with the text, so neighbouring logos never touch. */}
      <SvgLogo model={series.model} x={right + (compact ? 17 : 14)} y={series.y - (compact ? 6 : 9)} size={compact ? 12 : 18} />
      <circle cx={right + 42} cy={series.y} r={4} fill={color} />
      <text
        x={right + 53}
        y={series.y + 4.5}
        fontSize={series.model.codingAgent || compact ? 12 : 14}
        fontWeight="550"
        fill="var(--fg)"
      >
        {labelName !== name && <title>{name}</title>}
        {labelName}{apiSuffix && <tspan fontSize={11}> (API)</tspan>}
      </text>
      {series.model.codingAgent && (
        <text x={right + 53} y={series.y + 18} fontSize="10" fill="var(--fg-2)">
          {series.model.codingAgent.name}, {series.model.effortLabel}
        </text>
      )}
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
    labelSpacing,
    logTicks,
    path,
  } = geometry;

  const { activeModel, pinned, hover, togglePin } = interactions;
  const activeFamily = activeModel?.family ?? interactions.highlighted;
  const marked = activeModel ?? (activeFamily ? null : geometry.legend[0]);
  const guide = marked
    ? {
        x: x(marked[metric]!),
        y: y(marked[scoreMetric]!),
        color: modelColor(marked),
      }
    : null;

  // Leave adjacent dots visible when reasoning levels are tightly clustered.
  const crowded = guide && points.some((point) => point.row.id !== marked?.id &&
    Math.hypot(point.x - guide.x, point.y - guide.y) <= hitRadius);
  const radius = crowded ? 6.5 : 10;
  // Keep the level above its own marker, or beside it when another point is in the way.
  const level = marked && reasoningLevel(marked);
  const half = level ? captionWidth(level) / 2 : 0;
  const captionRight = scatterLabelGutter(width, settings.labels) ? right : width - 2;
  const caption = guide && level && [
    { x: Math.max(left + half, Math.min(captionRight - half, guide.x)), y: guide.y - 22 },
    { x: guide.x - half - 16, y: guide.y - 10 },
    { x: guide.x + half + 16, y: guide.y - 10 },
  ].find((pos) => pos.x - half >= left && pos.x + half <= captionRight && pos.y >= 8 &&
    !points.some((point) => Math.abs(point.x - pos.x) < half + 6 && Math.abs(point.y - pos.y) < 12));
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
    return nearestPoint(pointsRef.current, pointX, pointY, hitRadius)?.row ?? fallback;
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
        left={left}
        right={right}
        top={top}
        bottom={bottom}
        x={x}
        y={y}
        logTicks={logTicks}
        metric={metric}
        frontierEnabled={settings.frontier}
        frontierPath={frontierPath}
      />
      {guide && (
        <g
          stroke={guide.color}
          strokeWidth={1}
          strokeDasharray="5 4"
          opacity={activeModel ? 1 : 0.48}
          pointerEvents="none"
          aria-hidden="true"
        >
          <line x1={left} x2={guide.x} y1={guide.y} y2={guide.y} />
          <line x1={guide.x} x2={guide.x} y1={guide.y} y2={bottom} />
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
      {guide && (
        <g transform={`translate(${guide.x},${guide.y})`} pointerEvents="none" aria-hidden="true">
          <circle r={radius + (crowded ? 2 : 2.5)} fill="var(--panel)" />
          <circle r={radius} fill="none" stroke={guide.color} strokeWidth={2} />
          <circle r={crowded ? 3.5 : 5} fill={guide.color} />
          {caption && (
            <text x={caption.x - guide.x} y={caption.y - guide.y + 4} textAnchor="middle" fontSize={12} fontWeight={600}
              fill="var(--fg)" stroke="var(--panel)" strokeWidth={4} paintOrder="stroke">{level}</text>
          )}
        </g>
      )}
      {scatterLabelGutter(width, settings.labels) > 0 && (
        <g className={activeFamily ? 'scatter-labels-dimmed' : undefined}>
          {labels.map((entry) => (
            <ScatterLabelItem
              key={entry.model.id}
              series={entry}
              width={width}
              right={right}
              labelSpacing={labelSpacing}
              metric={metric}
              frontierDim={settings.frontier && !(entry.model.codingAgent ? frontierIds.has(entry.model.id) : frontierFamilies.has(entry.model.family))}
              isActiveLabel={activeFamily === entry.model.family}
              resting={!activeFamily && marked?.id === entry.model.id}
              pinned={pinned?.family === entry.model.family ? pinned : null}
              onHover={scheduleHover}
              onTogglePin={togglePin}
            />
          ))}
        </g>
      )}
    </>
  );
});
