import { useId, useMemo } from 'preact/hooks';
import { memo } from '../preact-lite';
import { taskCostLabel } from '../pricing-store';
import { SvgLogo } from '../Logo';
import { modelColor, modelColorPair, shortName } from '../model-presentation';
import { format, formatModelValue } from '../formatModel';
import { metrics, type Metric } from '../chart-definitions';
import type { Settings } from '../state';
import { pinHandlers, type Interactions } from './interactions';
import { apiSuffixWidth, barGeometry, captionLines, diagonalCaption, fitDiagonalCaption, type BarGeometry } from './bar-geometry';
import type { MeasuredRow } from './scatter-geometry';
import type { Model } from '../data/schema';

/** Pick label text against the translucent bar composited over each theme's chart panel. */
function barLabelColor(model: Model, opacity: number) {
  const [light, dark] = modelColorPair(model);
  function luminance(color: string, panel: string, alpha: number) {
    return [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
      const offset = index * 2 + 1;
      const foreground = Number.parseInt(color.slice(offset, offset + 2), 16);
      const background = Number.parseInt(panel.slice(offset, offset + 2), 16);
      const channel = (foreground * alpha + background * (1 - alpha)) / 255;
      return sum + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    }, 0);
  }
  function textColor(color: string, panel: string) {
    const background = luminance(color, panel, opacity);
    const whiteContrast = 1.05 / (background + 0.05);
    const darkContrast = (background + 0.05) / (luminance('#17213a', panel, 1) + 0.05);
    return whiteContrast > darkContrast ? '#ffffff' : '#17213a';
  }
  return `light-dark(${textColor(light, '#ffffff')}, ${textColor(dark, '#1b273b')})`;
}

const BarGrid = memo(function BarGrid({
  left,
  right,
  y,
  ticks,
  metric,
}: {
  left: number;
  right: number;
  y: BarGeometry['y'];
  ticks: number[];
  metric: Metric;
}) {
  return (
    <>
      {ticks.map((tick) => (
        <g key={tick} transform={`translate(0,${y(tick)})`}>
          <line x1={left} x2={right} stroke="var(--grid)" strokeDasharray="2 6" />
          <text x={left - 10} y={4} textAnchor="end" fill="var(--fg-3)" fontSize={11}>
            {format(tick, metric, true)}
          </text>
        </g>
      ))}
      <line x1={left} x2={right} y1={y(0)} y2={y(0)} stroke="var(--line-2)" />
    </>
  );
});

type PositionedGroup = BarGeometry['positioned'][number];

const BarGroup = memo(function BarGroup({
  group,
  columnClipId,
  metric,
  combined,
  settingsCombined,
  y,
  bottom,
  diagonal,
  diagonalMax,
  isActiveFamily,
  activeRowId,
  pinnedRowId,
  onHover,
  onTogglePin,
}: {
  group: PositionedGroup;
  columnClipId: string;
  metric: Metric;
  combined: boolean;
  settingsCombined: boolean;
  y: BarGeometry['y'];
  bottom: number;
  diagonal: boolean;
  diagonalMax: number;
  isActiveFamily: boolean;
  activeRowId: string | null;
  pinnedRowId: string | null;
  onHover: (model: MeasuredRow | null) => void;
  onTogglePin: (model: MeasuredRow) => void;
}) {
  const model = group.rows[0]!;
  const nameLines = useMemo(() => (diagonal ? null : captionLines(shortName(model), group.groupWidth - 6)), [diagonal, model, group.groupWidth]);
  const columnTop = y(Math.max(0, group.maximum));
  const columnBottom = y(Math.min(0, group.minimum));
  // Preserve the proportions of the original 4px corners on a 38px-wide bar.
  const columnRadius = (group.barWidth * 4) / 38;
  const combinedDividers = useMemo(
    () =>
      combined
        ? [...new Set(group.rows.map((row) => row.value))].filter((value) => y(value) > columnTop && y(value) < columnBottom)
        : null,
    [combined, group.rows, y, columnTop, columnBottom],
  );

  // A combined segment under 1px, such as a measured zero, paints last so the next segment can't cover it.
  const sliver = ({ row, baseline }: typeof group.bars[number]) => Math.abs(y(baseline) - y(row.value)) < 1;
  const bars = combined ? [...group.bars.filter((bar) => !sliver(bar)), ...group.bars.filter(sliver)] : group.bars;

  return (
    <g
      data-bar-family={model.family}
      data-bar-active={isActiveFamily ? 'true' : undefined}
      // Keyboard focus stays fully visible even while another model is pinned.
      className="[&:has(:focus-visible)]:opacity-100"
      pointerEvents="none"
    >
      {combined && (
        <defs>
          <clipPath id={columnClipId}>
            <rect
              x={group.bars[0]!.x}
              y={columnTop}
              width={group.barWidth}
              height={Math.max(1, columnBottom - columnTop)}
              rx={columnRadius}
            />
          </clipPath>
        </defs>
      )}
      {bars.map(({ row, x: barX, baseline, labelX, labelY, text }) => {
        const barY = y(row.value);
        const baseY = y(baseline);
        const segmentHeight = Math.abs(baseY - barY);
        const segmentOpacity = settingsCombined
          ? 0.95 - 0.5 * Math.min(1, row.effortOrder / 60)
          // The 0.74 floor keeps the faintest dark-mode bar, Luna at low effort, above 3:1 against the plot.
          : 0.74 + (0.26 * row.effortOrder) / 60;
        const effortMark =
          row.effort === 'max' ? 'Mx' : row.effortLabel.charAt(0).toUpperCase();
        const fullEffort = row.effortLabel;
        const abbreviatedEffort = fullEffort === 'medium' ? 'med' : fullEffort === 'minimal' ? 'min' : effortMark;
        const availableTextWidth = group.barWidth - 8;
        const effortLabel = fullEffort.length * 7 <= availableTextWidth ? fullEffort : abbreviatedEffort;
        const showEffort = combined && segmentHeight >= 28 && effortLabel.length * 7 <= availableTextWidth;
        const visibleLabel = !combined && group.barWidth > 6 ? `${effortMark}${text}, ` : '';
        const color = modelColor(row);
        return (
          <g
            key={row.id}
            opacity={activeRowId !== null && activeRowId !== row.id ? 0.65 : 1}
            role="button"
            tabindex={0}
            className="cursor-pointer focus-visible:opacity-100 focus-visible:[&>rect[data-focus-target]]:stroke-accent focus-visible:[&>rect[data-focus-target]]:stroke-[3] mobile:focus-visible:[outline:none]"
            aria-label={`${visibleLabel}${row.name}, ${row.effortLabel} reasoning, ${metric === 'cost' ? taskCostLabel(row) : metrics[metric].label} ${metric === 'time' && row.timeEstimate ? 'estimated ' : ''}${formatModelValue(row, metric)}`}
            aria-pressed={pinnedRowId === row.id}
            onMouseEnter={() => onHover(row)}
            onMouseLeave={() => onHover(null)}
            onFocus={() => onHover(row)}
            onBlur={() => onHover(null)}
            {...pinHandlers(row, onTogglePin)}
          >
            {/* Short separate bars get a 24px hit area from the baseline, so a $0.005 bar stays easy to hover and click.
                Stacked columns skip it, since it would cover the segments above. */}
            {!combined && segmentHeight < 24 && (
              <rect x={barX} y={barY <= baseY ? baseY - 24 : baseY} width={group.barWidth} height={24} fill="transparent" pointerEvents="all" />
            )}
            <rect
              data-focus-target
              data-bar-segment
              pointerEvents="visiblePainted"
              x={barX}
              // The column clips anything below its base, so a sliver there moves up to stay inside.
              y={combined ? Math.min(barY, baseY, Math.max(columnTop, columnBottom - 1)) : Math.min(barY, baseY)}
              width={group.barWidth}
              height={Math.max(1, segmentHeight)}
              rx={combined ? 0 : 4}
              clipPath={combined ? `url(#${columnClipId})` : undefined}
              fill={color}
              fillOpacity={segmentOpacity}
              // Opacity encodes effort; a full-colour edge keeps every segment above 3:1 against the plot.
              stroke={color}
              strokeWidth={1}
            />
            {showEffort && (
              <text
                x={barX + group.barWidth / 2}
                y={(barY + baseY) / 2}
                dy="0.35em"
                textAnchor="middle"
                fill={barLabelColor(row, segmentOpacity)}
                fontSize={12}
                fontWeight={500}
                pointerEvents="none"
              >
                {effortLabel}
              </text>
            )}
            {!combined && group.barWidth > 6 && (
              <text
                x={barX + group.barWidth / 2}
                y={bottom + 16}
                textAnchor="middle"
                fill="var(--fg-3)"
                fontSize={11}
              >
                {effortMark}
              </text>
            )}
            {text && (
              <text
                x={labelX}
                y={labelY}
                textAnchor="middle"
                fill="var(--fg-2)"
                fontSize={11}
              >
                {text}
              </text>
            )}
          </g>
        );
      })}
      {combinedDividers?.map((value) => (
        <line
          key={value}
          x1={group.bars[0]!.x}
          x2={group.bars[0]!.x + group.barWidth}
          y1={y(value)}
          y2={y(value)}
          stroke="var(--panel)"
          strokeWidth={1}
          clipPath={`url(#${columnClipId})`}
        />
      ))}
      {diagonal ? diagonalMax > 0 && (
        <g>
          <SvgLogo model={model} x={group.center - 7} y={bottom + 28} size={14} />
          {/* Dense plots set names on a diagonal from under the logo. Names past the cap keep a full-name tooltip. */}
          <text
            x={group.center + 4}
            y={bottom + 54}
            transform={`rotate(-${diagonalCaption.angle} ${group.center + 4} ${bottom + 54})`}
            textAnchor="end"
            fill="var(--fg-2)"
            fontSize={13}
            fontWeight={500}
            // The group ignores the pointer, so the caption opts back in for its tooltip.
            pointerEvents="visiblePainted"
          >
            <title>{shortName(model)}</title>
            {fitDiagonalCaption(shortName(model), diagonalMax - (metric === 'cost' && model.taskPricing?.basis === 'api-fallback' ? apiSuffixWidth : 0))}
            {metric === 'cost' && model.taskPricing?.basis === 'api-fallback' && (
              <tspan fontSize={11} fontWeight={400} fill="var(--fg-3)"> (API)</tspan>
            )}
          </text>
        </g>
      ) : group.groupWidth > 33 && nameLines && (
        <g>
          <SvgLogo model={model} x={group.center - 7} y={bottom + 28} size={14} />
          <text
            x={group.center}
            y={bottom + 58}
            textAnchor="middle"
            fill="var(--fg-2)"
            fontSize={13}
            fontWeight={500}
          >
            {nameLines.map((line, lineIndex) => (
              <tspan key={lineIndex} x={group.center} dy={lineIndex ? 16 : 0}>{line}</tspan>
            ))}
            {metric === 'cost' && model.taskPricing?.basis === 'api-fallback' && (
              <tspan x={group.center} dy={15} fontSize={11} fontWeight={400} fill="var(--fg-3)">API</tspan>
            )}
          </text>
        </g>
      )}
    </g>
  );
});

export const Bars = memo(function Bars({
  rows,
  metric,
  settings,
  width,
  height,
  interactions,
  geometry: providedGeometry,
}: {
  rows: MeasuredRow[];
  metric: Metric;
  settings: Settings;
  width: number;
  height: number;
  interactions: Interactions;
  geometry?: BarGeometry;
}) {
  const clipId = useId();
  const combined = settings.grouped && settings.combined;
  const fallbackGeometry = useMemo(
    () => (providedGeometry ? null : barGeometry(rows, metric, width, height, settings.grouped, settings.descending ?? false, settings.combined)),
    [providedGeometry, rows, metric, width, height, settings.grouped, settings.descending, settings.combined],
  );
  const { left, right, bottom, y, ticks, positioned, diagonal, diagonalMax } = providedGeometry ?? fallbackGeometry!;
  const { activeModel, pinned, hover, togglePin } = interactions;
  const activeFamily = activeModel?.family ?? interactions.highlighted;
  const activeValue = activeModel?.[metric];
  const guideY = activeValue == null ? null : y(activeValue);

  return (
    <>
      <BarGrid left={left} right={right} y={y} ticks={ticks} metric={metric} />
      <g className={activeFamily ? 'bars-dimmed' : undefined}>
        {positioned.map((group, index) => {
          const family = group.rows[0]!.family;
          const isActiveFamily = activeFamily === family;
          return (
            <BarGroup
              key={group.id}
              group={group}
              columnClipId={`${clipId}-${index}`}
              metric={metric}
              combined={combined}
              settingsCombined={settings.combined}
              y={y}
              bottom={bottom}
              diagonal={diagonal}
              diagonalMax={diagonalMax}
              isActiveFamily={isActiveFamily}
              activeRowId={activeModel?.family === family ? activeModel.id : null}
              pinnedRowId={pinned?.family === family ? pinned.id : null}
              onHover={hover}
              onTogglePin={togglePin}
            />
          );
        })}
      </g>
      {activeModel && guideY !== null && (
        <line
          x1={left}
          x2={right}
          y1={guideY}
          y2={guideY}
          stroke={modelColor(activeModel)}
          strokeWidth={1}
          strokeDasharray="6 4"
          pointerEvents="none"
          aria-hidden="true"
        />
      )}
    </>
  );
});

/** Keep the value reference visible while dense columns scroll underneath. */
export const FixedBarAxis = memo(function FixedBarAxis({
  left,
  y,
  ticks,
  metric,
  width,
  height,
}: {
  left: number;
  y: BarGeometry['y'];
  ticks: number[];
  metric: Metric;
  width: number;
  height: number;
}) {
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full font-sans" viewBox={`0 0 ${width} ${height}`} data-fixed-bar-axis>
      <rect width={left} height={height} fill="var(--panel)" />
      {ticks.map((tick) => (
        <text key={tick} x={left - 10} y={y(tick) + 4} textAnchor="end" fill="var(--fg-3)" fontSize={11}>
          {format(tick, metric, true)}
        </text>
      ))}
    </svg>
  );
});
