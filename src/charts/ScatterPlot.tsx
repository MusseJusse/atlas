import type { MouseEvent } from 'react';
import { formatModelValue, formatTick, metricLabel, metrics, type Metric } from '../formatModel';
import { modelColor, textColor } from '../model-presentation';
import { scoreHeaderHeight, type ScatterGeometry, type ScatterPoint, type ScatterRow } from './scatter-geometry';
import { scatterLabels } from './scatter-labels';
import { pinHandlers, type ChartSelection } from './selection';
import { nearestPoint, useTouchScrub } from './touch';

export function ScatterPlot({ geometry, cluster, metric, phone, frontier, selection, title, description }: {
  geometry: ScatterGeometry;
  cluster: readonly ScatterPoint[];
  metric: Metric;
  phone: boolean;
  /** Dim everything off the frontier. */
  frontier: boolean;
  selection: ChartSelection;
  title: string;
  description: string;
}) {
  const { width, height, left, right, top, bottom, x, y, points, series, frontierIds, path } = geometry;
  const { active, family, preview, togglePin, clear } = selection;
  const touch = useTouchScrub(points, cluster, selection);
  const names = phone && !family ? scatterLabels(geometry) : [];
  const dimmed = (id: string) => frontier && !frontierIds.has(id);
  const frontierFamilies = new Set(geometry.frontier.map((row) => row.family));

  // Dots overlap, so the pointer belongs to the nearest one rather than the one drawn last.
  const pointAt = (event: MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return nearestPoint(points, { x: event.clientX - box.left, y: event.clientY - box.top }, 13);
  };

  return (
    <div className="chart-frame">
      <svg
        className="chart-svg chart-svg-scatter"
        style={{ width }}
        viewBox={`0 0 ${width} ${height}`}
        role="group"
        aria-label={`${metrics[metric].label} versus ${metrics.intelligence.label}`}
        {...touch}
        onMouseMove={(event) => {
          const id = pointAt(event)?.row.id;
          preview(id ? { kind: 'hover', id } : { kind: 'none' });
        }}
        onMouseLeave={() => preview({ kind: 'none' })}
        onClick={(event) => {
          const hit = pointAt(event);
          if (!hit) return clear();
          event.currentTarget.querySelector<SVGGElement>(`[data-point="${CSS.escape(hit.row.id)}"]`)?.focus({ preventScroll: true });
          togglePin(hit.row.id);
        }}
      >
        <title>{title}</title>
        <desc>{description}</desc>
        <rect className="chart-background" width={width} height={height} fill="var(--panel)" />
        <Axes geometry={geometry} metric={metric} />
        {frontier && (
          <path d={path(geometry.frontier)} fill="none" stroke="var(--accent)" strokeWidth="1.8" strokeDasharray="6 5" opacity="0.65" />
        )}
        <g fill="none" aria-hidden="true" opacity="0.68">
          {names.map(({ point, line }) => (
            <path key={point.row.id} d={`M${line.map((at) => `${at.x},${at.y}`).join('L')}`} stroke={modelColor(point.row)} opacity={dimmed(point.row.id) ? 0.15 : 1} />
          ))}
        </g>
        {geometry.connectors && (
          <g fill="none" aria-hidden="true">
            {geometry.labels.map((row, index) => (
              <path
                key={row.id}
                d={`M${x(row.value) + 8},${y(row.score)} H${right + 8} L${right + 58},${scoreHeaderHeight + (index + 0.5) * geometry.rowHeight} h12`}
                stroke={modelColor(row)}
                opacity={active?.id === row.id || (!active && family === row.family) ? 1
                  : family || (frontier && !frontierFamilies.has(row.family)) ? 0.1 : 'var(--leader-opacity)'}
              />
            ))}
          </g>
        )}
        {active && (
          <g stroke={modelColor(active)} strokeDasharray="6 4" opacity="0.6" aria-hidden="true">
            <line x1={left} x2={right} y1={y(active.intelligence!)} y2={y(active.intelligence!)} />
            <line x1={x(active[metric]!)} x2={x(active[metric]!)} y1={top} y2={bottom} />
          </g>
        )}
        <g className={family ? 'scatter-dimmed' : undefined}>
          {series.map((line) => (
            <g key={line.family} className="scatter-series" data-series-family={line.family} data-series-active={line.family === family || undefined}>
              <path d={path(line.rows)} fill="none" stroke={modelColor(line.endpoint)} strokeWidth="2.25"
                opacity={!frontier ? 0.78 : frontierFamilies.has(line.family) ? 0.25 : 0.08} />
              {line.rows.map((row) => (
                <g
                  key={row.id}
                  role="button"
                  tabindex={0}
                  className="scatter-pt"
                  aria-label={`${row.name}, ${row.effortLabel}, ${metricLabel(row, metric)} ${formatModelValue(row, metric)}, ${metrics.intelligence.label} ${row.score.toFixed(2)}`}
                  aria-pressed={selection.pinned?.id === row.id}
                  data-point={row.id}
                  data-active={active?.id === row.id || undefined}
                  opacity={dimmed(row.id) && line.family !== family ? 0.15 : 1}
                  onFocus={() => preview({ kind: 'hover', id: row.id })}
                  onBlur={() => preview({ kind: 'none' })}
                  onKeyDown={pinHandlers(row.id, selection).onKeyDown}
                >
                  <circle cx={x(row.value)} cy={y(row.score)} r={13} fill="transparent" />
                  <Dot row={row} geometry={geometry} highlighted={frontier && frontierIds.has(row.id)} />
                </g>
              ))}
            </g>
          ))}
        </g>
        <g aria-hidden="true" fontSize="12" fontWeight="600" textAnchor="middle" pointerEvents="none" stroke="var(--panel)" strokeWidth="4" strokeLinejoin="round" style={{ paintOrder: 'stroke' }}>
          {names.map(({ point, name, x, y }) => (
            <text key={point.row.id} data-label-point={point.row.id} x={x} y={y + 4} fill={textColor(point.row)} opacity={dimmed(point.row.id) ? 0.15 : 1}>{name}</text>
          ))}
        </g>
        {active && (
          <g className="scatter-active-marker" aria-hidden="true">
            <circle className="scatter-active-halo" cx={x(active[metric]!)} cy={y(active.intelligence!)} r={selection.current.kind === 'scrub' ? 13 : 10}
              fill={modelColor(active)} fillOpacity={0.1} stroke={modelColor(active)} strokeWidth={1.2} strokeOpacity={0.55} />
            {points.filter((point) => point.row.id === active.id).map(({ row }) => <Dot key={row.id} row={row} geometry={geometry} highlighted={frontier && frontierIds.has(row.id)} />)}
          </g>
        )}
      </svg>
    </div>
  );
}

/** Filled for a model's highest visible level, hollow for the levels below it. */
function Dot({ row, geometry: { x, y, labels }, highlighted }: { row: ScatterRow; geometry: ScatterGeometry; highlighted: boolean }) {
  const color = modelColor(row);
  const style = labels.includes(row)
    ? { r: 6.7, fill: color, stroke: 'var(--panel)', strokeWidth: 1.7 }
    : { r: 4.2, fill: 'var(--panel)', stroke: color, strokeWidth: 2.2 };
  return <circle cx={x(row.value)} cy={y(row.score)} {...style} stroke={highlighted ? 'var(--accent)' : style.stroke} />;
}

function Axes({ geometry: { left, right, top, bottom, x, y, xTicks, yTicks }, metric }: { geometry: ScatterGeometry; metric: Metric }) {
  return (
    <g fill="var(--fg-3)" fontSize="12">
      {yTicks.map((tick) => (
        <g key={tick} transform={`translate(0,${y(tick)})`}>
          <line x1={left} x2={right} stroke="var(--grid)" strokeWidth="0.85" />
          <text x={left - 17} y={4} textAnchor="end">{tick}</text>
        </g>
      ))}
      {xTicks.map((tick) => (
        <g key={tick} transform={`translate(${x(tick)},${bottom})`}>
          <line y1={top - bottom} stroke="var(--grid)" strokeWidth="0.75" />
          <line y2={5} stroke="var(--line-2)" />
          <text y={26} textAnchor="middle">{formatTick(tick, metric)}</text>
        </g>
      ))}
      <line x1={left} x2={right} y1={bottom} y2={bottom} stroke="var(--line-2)" />
    </g>
  );
}
