import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Model } from '../data/schema';
import { formatModelValue, formatTick, metricLabel, type Metric } from '../formatModel';
import { SvgLogo } from '../Logo';
import { labelColor, modelColor } from '../model-presentation';
import { captionAngle, isApiFallback, type BarGeometry } from './bar-geometry';
import { pinHandlers, type ChartSelection } from './selection';

type Group = BarGeometry['groups'][number];
type PlotProps = { geometry: BarGeometry; metric: Metric; combined: boolean; selection: ChartSelection };

export function BarPlot({ available, bestAtEnd, label, title, description, ...plot }: PlotProps & {
  /** The width on screen. A wider plot scrolls sideways under a fixed axis. */
  available: number;
  bestAtEnd: boolean;
  label: string;
  title: string;
  description: string;
}) {
  const { geometry, metric, selection } = plot;
  const { width, height, left, right, y, ticks, groups } = geometry;
  const { active, family, clear } = selection;
  const scroller = useRef<HTMLDivElement>(null);
  // Which sides hide more bars. Booleans, so scrolling only redraws the plot when a shadow appears or goes.
  const [moreLeft, setMoreLeft] = useState(false);
  const [moreRight, setMoreRight] = useState(false);
  const scrolls = width > available;
  function updateShadows({ scrollLeft }: HTMLElement) {
    setMoreLeft(scrollLeft > 1);
    setMoreRight(scrollLeft < width - available - 1);
  }
  useLayoutEffect(() => {
    if (!scroller.current) return;
    scroller.current.scrollLeft = bestAtEnd ? width : 0;
    updateShadows(scroller.current);
  }, [bestAtEnd, width, scrolls]);
  useLayoutEffect(() => { if (scroller.current) updateShadows(scroller.current); }, [available]);
  const edge = 'pointer-events-none absolute top-[25px] bottom-0 z-[1] w-3 from-[var(--scroll-shadow)] to-transparent';

  return (
    <>
      <div
        ref={scroller}
        className={`absolute inset-0 ${scrolls ? 'overflow-x-auto overflow-y-hidden [scrollbar-width:thin]' : 'overflow-hidden'} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent`}
        onScroll={(event) => updateShadows(event.currentTarget)}
        style={{ scrollPaddingInline: `${left + 8}px 8px` }}
        {...(scrolls && { tabIndex: 0, role: 'region', 'aria-label': `${label}, scrolls sideways to show all ${groups.length} ${groups.some((group) => group.rows.length > 1) ? 'models' : 'configurations'}` })}
      >
        <svg
          className="absolute inset-0 block size-full font-sans [&_g[role=button]:focus]:[outline:none]"
          style={{ width }}
          viewBox={`0 0 ${width} ${height}`}
          role="group"
          aria-label={`${label} by model`}
        >
          <title>{title}</title>
          <desc>{description}</desc>
          <rect className="chart-background" width={width} height={height} fill="var(--panel)" onClick={clear} />
          {ticks.map((tick) => <line key={tick} x1={left} x2={right} y1={y(tick)} y2={y(tick)} stroke="var(--grid)" strokeDasharray="2 6" />)}
          <line x1={left} x2={right} y1={y(0)} y2={y(0)} stroke="var(--line-2)" />
          <g className={family ? 'bars-dimmed' : undefined}>
            {groups.map((group) => <BarGroup key={group.id} group={group} {...plot} />)}
          </g>
          {active && (
            <line x1={left} x2={right} y1={y(active[metric]!)} y2={y(active[metric]!)} stroke={modelColor(active)} strokeDasharray="6 4" pointerEvents="none" />
          )}
        </svg>
      </div>
      {scrolls && moreLeft && <div aria-hidden="true" className={`${edge} bg-linear-to-r`} style={{ left }} />}
      {scrolls && moreRight && <div aria-hidden="true" className={`${edge} right-0 bg-linear-to-l`} />}
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full font-sans" viewBox={`0 0 ${available} ${height}`} data-fixed-bar-axis>
        <rect width={left} height={height} fill="var(--panel)" />
        {ticks.map((tick) => <text key={tick} x={left - 10} y={y(tick) + 4} textAnchor="end" fill="var(--fg-3)" fontSize={11}>{formatTick(tick, metric)}</text>)}
      </svg>
    </>
  );
}

/** One letter per level, so "Mx" tells max from medium. */
function effortMark({ effort, effortLabel }: Pick<Model, 'effort' | 'effortLabel'>) {
  return effort === 'max' ? 'Mx' : effortLabel.charAt(0).toUpperCase();
}

/** Opacity encodes effort. A full-colour edge keeps every segment above 3:1 against the plot. */
function barOpacity({ effortOrder }: Model, combined: boolean) {
  return combined ? 0.95 - effortOrder / 120 : 0.74 + (0.26 * effortOrder) / 60;
}

/** The level's name inside a stacked bar, shortened when it's too wide. */
function segmentName(row: Model, width: number) {
  const name = row.effortLabel;
  if (name.length * 7 <= width) return name;
  // "min" and "med" share a letter.
  return name.startsWith('m') ? name.slice(0, 3) : effortMark(row);
}

/** A line where each level of a stacked bar ends. */
function StackDividers({ group: { bars, columnX, barWidth, minimum, maximum }, y }: { group: Group; y: BarGeometry['y'] }) {
  return bars.filter(({ row }) => row.value !== 0 && row.value > Math.min(0, minimum) && row.value < Math.max(0, maximum)).map(({ row }) => (
    <line key={row.id} x1={columnX} x2={columnX + barWidth} y1={y(row.value)} y2={y(row.value)} stroke="var(--panel)" />
  ));
}

function BarGroup({ group, geometry: { y, bottom, diagonal, labels }, metric, combined, selection }: PlotProps & { group: Group }) {
  const { active, pinned, family, preview } = selection;
  const clipId = useId();
  const { barWidth, center, caption, columnX } = group;
  const model = group.rows[0]!;
  const columnTop = y(Math.max(0, group.maximum));
  const columnHeight = Math.max(1, y(Math.min(0, group.minimum)) - columnTop);
  return (
    <g data-bar-family={model.family} data-bar-active={model.family === family || undefined} pointerEvents="none">
      {combined && <clipPath id={clipId}><rect x={columnX} y={columnTop} width={barWidth} height={columnHeight} rx={barWidth / 10} /></clipPath>}
      {group.bars.map(({ row, x, from, value }) => {
        const barTop = Math.min(y(row.value), y(from));
        const barHeight = Math.max(1, Math.abs(y(row.value) - y(from)));
        const label = labels.get(row.id);
        const visibleText = combined ? '' : `${effortMark(row)}${label ? value : ''}, `;
        const opacity = barOpacity(row, combined);
        return (
          <g
            key={row.id}
            role="button"
            tabindex={0}
            opacity={active?.family === row.family && active.id !== row.id ? 0.65 : 1}
            className="cursor-pointer focus-visible:opacity-100 focus-visible:[&>rect[data-bar-segment]]:stroke-accent focus-visible:[&>rect[data-bar-segment]]:stroke-[3]"
            // Starts with the text drawn at the bar, so voice control can use it.
            aria-label={`${visibleText}${row.name}, ${row.effortLabel} reasoning, ${metricLabel(row, metric)} ${formatModelValue(row, metric)}`}
            aria-pressed={pinned?.id === row.id}
            onMouseEnter={() => preview({ kind: 'hover', id: row.id })}
            onMouseLeave={() => preview({ kind: 'none' })}
            onFocus={() => preview({ kind: 'hover', id: row.id })}
            onBlur={() => preview({ kind: 'none' })}
            {...pinHandlers(row.id, selection)}
          >
            {/* Short bars get a 24px hit area. Stacked ones skip it, since it would cover their neighbours. */}
            {!combined && barHeight < 24 && <rect x={x} y={Math.min(y(0), barTop) + Math.min(0, barHeight - 24)} width={barWidth} height={24} fill="transparent" pointerEvents="all" />}
            <rect
              data-bar-segment
              pointerEvents="visiblePainted"
              x={x}
              y={barTop}
              width={barWidth}
              height={barHeight}
              rx={combined ? 0 : 4}
              clipPath={combined ? `url(#${clipId})` : undefined}
              fill={modelColor(row)}
              fillOpacity={opacity}
              stroke={modelColor(row)}
            />
            {combined
              ? barHeight >= 28 && <text x={center} y={barTop + barHeight / 2} dy="0.35em" textAnchor="middle" fill={labelColor(row, opacity)} fontSize={12} fontWeight={500}>{segmentName(row, barWidth - 8)}</text>
              : barWidth > 6 && <text x={x + barWidth / 2} y={bottom + 16} textAnchor="middle" fill="var(--fg-3)" fontSize={11}>{effortMark(row)}</text>}
            {label && <text x={label.x} y={label.y} textAnchor="middle" fill="var(--fg-2)" fontSize={11}>{value}</text>}
          </g>
        );
      })}
      {combined && <StackDividers group={group} y={y} />}
      <SvgLogo model={model} x={center - 7} y={bottom + 28} size={14} />
      {/* Dense plots slant their names from under the logo. */}
      <text
        fill="var(--fg-2)"
        fontSize={13}
        fontWeight={500}
        pointerEvents="visiblePainted"
        {...(diagonal
          ? { x: center + 4, y: bottom + 54, textAnchor: 'end', transform: `rotate(-${captionAngle} ${center + 4} ${bottom + 54})` }
          : { x: center, y: bottom + 58, textAnchor: 'middle' })}
      >
        <title>{model.name}</title>
        {caption.map((line, index) => <tspan key={line} x={diagonal ? undefined : center} dy={index ? 16 : 0}>{line}</tspan>)}
        {isApiFallback(model, metric) && (
          <tspan x={diagonal ? undefined : center} dy={diagonal ? 0 : 15} fontSize={11} fontWeight={400} fill="var(--fg-3)">{diagonal ? ' (API)' : 'API'}</tspan>
        )}
      </text>
    </g>
  );
}
