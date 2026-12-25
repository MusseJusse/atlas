import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { CSSProperties, RefObject } from 'react';
import { memo } from '../preact-lite';
import { ChevronDown } from '../Icons';
import './chart-extras.css';
import { Logo } from '../Logo';
import { barGroups } from './bar-groups';
import { modelColor, shortName } from '../model-presentation';
import { format, formatTick, formatModelValue } from '../formatModel';
import { metrics, type Metric } from '../chart-definitions';
import { barDomain, linearScale, logScale } from '../scales';
import { ConfigurationDetails } from './ConfigurationDetails';
import { spacedAxisTicks, type MeasuredRow } from './geometry';
import { overlappingConfigurations, durationTicks } from './ranking-geometry';
import type { Interactions } from './interactions';

type PreparedRankingGroup = {
  id: string;
  family: string;
  minimum: number;
  maximum: number;
  rows: MeasuredRow[];
  configurations: MeasuredRow[];
  best: MeasuredRow;
  overlapCount: number;
  orderedDots: MeasuredRow[];
};

const RankingRow = memo(function RankingRow({
  group,
  index,
  metric,
  grouped,
  descending,
  logarithmic,
  ticks,
  position,
  open,
  highlighted,
  pinnedId,
  selectedModel,
  rootRef,
  onToggleExpand,
  onHighlight,
  onTogglePin,
}: {
  group: PreparedRankingGroup;
  index: number;
  metric: Metric;
  grouped: boolean;
  descending: boolean;
  logarithmic: boolean;
  ticks: number[];
  position: (value: number) => number;
  open: boolean;
  highlighted: boolean;
  pinnedId: string | null;
  selectedModel: MeasuredRow | null;
  rootRef: RefObject<HTMLDivElement | null>;
  onToggleExpand: (groupId: string, button: HTMLButtonElement) => void;
  onHighlight: (family: string | null) => void;
  onTogglePin: (model: MeasuredRow) => void;
}) {
  const { best, configurations, overlapCount, orderedDots } = group;
  const zero = logarithmic ? 0 : position(0);
  const endpoint = position(best.value);

  return (
    <div className="ranking-model" style={{ '--model-color': modelColor(best) } as CSSProperties}>
      <button
        className="ranking-row ranking-grid"
        aria-label={`${best.name}, rank ${index + 1}, ${metrics[metric].label}. ${descending ? 'Highest' : 'Lowest'} ${metric === 'time' && best.timeEstimate ? 'estimated ' : ''}${formatModelValue(best, metric)}. ${group.rows.length} ${group.rows.length === 1 ? 'configuration' : 'configurations'}, range ${format(group.minimum, metric)} to ${format(group.maximum, metric)}. ${overlapCount > 1 ? `${overlapCount} configurations overlap visually. ` : ''}${open ? 'Hide' : 'Show'} configurations.`}
        data-highlighted={highlighted || undefined}
        onPointerEnter={(event) => { if (event.pointerType !== 'touch') onHighlight(best.family); }}
        onPointerLeave={(event) => { if (event.pointerType !== 'touch') onHighlight(null); }}
        onFocus={() => onHighlight(best.family)}
        onBlur={() => onHighlight(null)}
        data-best-value={best.value}
        aria-expanded={open}
        aria-controls={`ranking-${metric}-${group.id}`}
        onClick={(event) => onToggleExpand(group.id, event.currentTarget)}
      >
        <span className="ranking-name">
          <span className="ranking-number">{index + 1}</span>
          <Logo model={best} size={19} />
          <span>
            {shortName(best)}
            {metric === 'time' && best.timeEstimate ? (
              <small>Estimated time</small>
            ) : grouped ? (
              <small>{group.rows.length} {group.rows.length === 1 ? 'configuration' : 'configurations'}</small>
            ) : (
              <small>{lineStart(best.effortLabel)}</small>
            )}
            {metric === 'cost' && best.taskPricing?.basis === 'api-fallback' && <small>API fallback</small>}
          </span>
        </span>
        <span className="ranking-plot" aria-hidden="true">
          {ticks.map((tick) => <span className={`ranking-gridline${tick === 0 ? ' ranking-zero' : ''}`} key={tick} style={{ left: `${position(tick)}%` }} />)}
          <span className={`ranking-bar${best.value < 0 ? ' ranking-negative' : ''}`} style={{ left: `${Math.min(zero, endpoint)}%`, width: `${Math.abs(endpoint - zero)}%` }} />
          <span className="ranking-range" style={{ left: `${position(group.minimum)}%`, width: `${position(group.maximum) - position(group.minimum)}%` }} />
          {orderedDots.map((row) => <span className={`ranking-dot${row.id === best.id ? ' ranking-best' : ''}`} data-configuration={row.id} key={row.id} style={{ left: `${position(row.value)}%` }} />)}
        </span>
        <span className="ranking-value">
          <span>
            <b>{formatModelValue(best, metric)}</b>
            {overlapCount > 1 && <small title="Show configurations to compare exact values.">{overlapCount} levels overlap</small>}
          </span>
          <ChevronDown data-expand-indicator size={14} aria-hidden="true" style={{ transform: open ? 'rotate(180deg)' : undefined }} />
        </span>
      </button>
      {open && (
        <div id={`ranking-${metric}-${group.id}`} className="ranking-expanded">
          <div className="ranking-configurations" role="group" aria-label={`${best.name} reasoning configurations`}>
            {configurations.map((row) => (
              <button
                key={row.id}
                aria-pressed={pinnedId === row.id}
                onClick={(event) => {
                  const pinning = pinnedId !== row.id;
                  // Keyboard activation has no pointer detail; its focus moves into the inspector, and closing returns it here.
                  const keyboard = event.detail === 0;
                  onTogglePin(row);
                  const panel = event.currentTarget.closest('.ranking-expanded');
                  requestAnimationFrame(() => {
                    panel?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
                    if (pinning && keyboard) panel?.querySelector<HTMLElement>('.ranking-inspector')?.focus({ preventScroll: true });
                  });
                }}
              >
                <span>{row.codingAgent?.configuration ?? lineStart(row.effortLabel)}</span>
                <b>{formatModelValue(row, metric)}</b>
              </button>
            ))}
          </div>
          {selectedModel && (
            <aside aria-label="Selected configuration" className="ranking-inspector" tabIndex={-1}>
              <ConfigurationDetails
                model={selectedModel}
                metric={metric}
                pinned
                onClose={() => {
                  rootRef.current?.querySelector<HTMLButtonElement>('.ranking-configurations button[aria-pressed="true"]')?.focus();
                  onTogglePin(selectedModel);
                }}
              />
            </aside>
          )}
        </div>
      )}
    </div>
  );
});

/** One shared scale, one row per model, and every measured reasoning configuration. */
export const Ranking = memo(function Ranking({ rows, metric, grouped, descending, interactions, logarithmic }: {
  rows: MeasuredRow[]; metric: Metric; grouped: boolean; descending: boolean; interactions: Interactions; logarithmic: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [prevMetric, setPrevMetric] = useState(metric);
  if (prevMetric !== metric) {
    setPrevMetric(metric);
    setExpanded(null);
  }
  const [plotWidth, setPlotWidth] = useState(300);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const measure = () => {
      const width = element.querySelector('.ranking-plot')?.getBoundingClientRect().width;
      if (width && width > 0) setPlotWidth((prev) => (Math.abs(prev - width) < 0.5 ? prev : width));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);

  const { groups, position, ticks } = useMemo(() => {
    const rawGroups = barGroups(rows, metric, grouped, descending, descending ? 'maximum' : 'minimum');
    const values = rows.map((row) => row.value);
    const domain = logarithmic ? [Math.min(...values) / 1.3, Math.max(...values) * 1.1] as const : barDomain(values, 0.05);
    const scale = logarithmic ? logScale(domain, [0, 100]) : linearScale(domain, [0, 100], { nice: true });
    const candidates = metric === 'time' ? durationTicks(domain[1]) : logarithmic
      ? scale.ticks(4).filter((value) => Math.abs(Math.log10(value) - Math.round(Math.log10(value))) < 0.001)
      : scale.ticks(4);
    const ticks = spacedAxisTicks(candidates.length > 1 ? candidates : scale.ticks(4), (value) => scale(value) * plotWidth / 100, metric).map((tick) => tick.value);
    const groups: PreparedRankingGroup[] = rawGroups.map((group) => {
      const configurations = group.rows.toSorted((a, b) => (a.value - b.value) * (descending ? -1 : 1));
      const best = configurations[0]!;
      const overlapCount = overlappingConfigurations(group.rows.map((row) => ({ id: row.id, x: scale(row.value) * plotWidth / 100 })));
      const orderedDots = [...group.rows.filter((row) => row.id !== best.id), best];
      return {
        id: group.id,
        family: best.family,
        minimum: group.minimum,
        maximum: group.maximum,
        rows: group.rows,
        configurations,
        best,
        overlapCount,
        orderedDots,
      };
    });
    return { groups, position: scale, ticks };
  }, [rows, metric, grouped, descending, logarithmic, plotWidth]);

  const handleToggleExpand = useCallback((groupId: string, button: HTMLButtonElement) => {
    setExpanded((current) => {
      const opening = current !== groupId;
      if (opening) {
        requestAnimationFrame(() => button.nextElementSibling?.scrollIntoView({ block: 'nearest', behavior: 'instant' }));
      }
      return opening ? groupId : null;
    });
  }, []);

  const pinnedId = interactions.pinned?.id ?? null;

  return (
    <div ref={root} className="ranking" role="group" aria-label={`${metrics[metric].label} by model`}>
      <div className="ranking-key">
        <span><svg aria-hidden="true" width="32" height="16" viewBox="0 0 32 16"><path d="M0 4h26v8H0z" fill="currentColor" opacity=".16" /><circle cx="26" cy="8" r="4" fill="currentColor" /></svg>{descending ? 'Highest' : 'Lowest'} value</span>
        <span><svg aria-hidden="true" width="32" height="16" viewBox="0 0 32 16"><path d="M5 8h22" stroke="currentColor" strokeWidth="2" /><circle cx="5" cy="8" r="3" fill="var(--panel)" stroke="currentColor" strokeWidth="2" /><circle cx="27" cy="8" r="3" fill="var(--panel)" stroke="currentColor" strokeWidth="2" /></svg>Reasoning range</span>
      </div>
      <div className="ranking-axis ranking-grid" aria-hidden="true">
        <span>Model</span>
        <span className="ranking-ticks">{ticks.map((tick) => <span key={tick} style={{ left: `${position(tick)}%` }}>{formatTick(tick, metric)}</span>)}</span>
        <span className="text-right">{descending ? 'Highest' : 'Lowest'}</span>
      </div>
      <div className="ranking-rows">
        {groups.map((group, index) => {
          const isOpen = expanded === group.id;
          const pinnedInGroup = isOpen && pinnedId && group.rows.some((row) => row.id === pinnedId) ? interactions.activeModel as MeasuredRow | null : null;
          return (
            <RankingRow
              key={group.id}
              group={group}
              index={index}
              metric={metric}
              grouped={grouped}
              descending={descending}
              logarithmic={logarithmic}
              ticks={ticks}
              position={position}
              open={isOpen}
              highlighted={interactions.highlighted === group.family}
              pinnedId={isOpen ? pinnedId : null}
              selectedModel={pinnedInGroup}
              rootRef={root}
              onToggleExpand={handleToggleExpand}
              onHighlight={interactions.highlight}
              onTogglePin={interactions.togglePin}
            />
          );
        })}
      </div>
    </div>
  );
});

/** Effort labels are lowercase mid-sentence; at the start of their own line they take a capital, like "Default". */
function lineStart(label: string) {
  return label.charAt(0).toUpperCase() + label.slice(1);
}
