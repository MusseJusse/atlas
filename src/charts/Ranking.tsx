import { useState } from 'preact/hooks';
import { capitalize, format, formatModelValue, formatTick, metrics, shortName, type Metric } from '../formatModel';
import { ChevronDown } from '../Icons';
import { Logo } from '../Logo';
import { modelColor } from '../model-presentation';
import { useElementSize } from '../hooks';
import { barDomain, durationTicks, linearScale, niceDomain, roundTicks, spacedLabels } from '../scales';
import { barGroups } from './bar-geometry';
import { ConfigurationDetails } from './ConfigurationDetails';
import type { MeasuredRow } from './scatter-geometry';
import { familyPreview, type ChartSelection } from './selection';

/** How many levels sit too close together to tell apart. */
function overlapping(rows: readonly MeasuredRow[], x: (value: number) => number) {
  const dots = rows.map((row) => x(row.value));
  return dots.filter((dot, index) => dots.some((other, at) => at !== index && Math.abs(other - dot) < 10)).length;
}

/** Keep a panel in view as it opens. Outside the component, so a render doesn't scroll again. */
const reveal = (panel: HTMLElement | null) => panel?.scrollIntoView({ block: 'nearest' });

/** Phone bar chart: one shared scale, one row per model, and a dot for every reasoning level. */
export function Ranking({ rows, metric, grouped, order, selection }: {
  rows: readonly MeasuredRow[];
  metric: Metric;
  grouped: boolean;
  order: 'asc' | 'desc';
  selection: ChartSelection;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const { ref, width } = useElementSize();
  const { pinned, family, togglePin, clear } = selection;
  const end = order === 'desc' ? 'maximum' : 'minimum';
  const extreme = order === 'desc' ? 'Highest' : 'Lowest';
  const domain = niceDomain(barDomain(rows.map((row) => row.value), 0.05));
  const position = linearScale(domain, [0, 100]);
  const pixels = linearScale(domain, [0, width]);
  const ticks = spacedLabels(metric === 'time' ? durationTicks(domain) : roundTicks(domain, 4), pixels, metric);

  return (
    <div className="ranking" role="group" aria-label={`${metrics[metric].label} by model`}>
      <div className="ranking-key">
        <span><svg aria-hidden="true" width="32" height="16" viewBox="0 0 32 16"><path d="M0 4h26v8H0z" fill="currentColor" opacity=".16" /><circle cx="26" cy="8" r="4" fill="currentColor" /></svg>{extreme} value</span>
        <span><svg aria-hidden="true" width="32" height="16" viewBox="0 0 32 16" stroke="currentColor" strokeWidth="2" fill="var(--panel)"><path d="M5 8h22" /><circle cx="5" cy="8" r="3" /><circle cx="27" cy="8" r="3" /></svg>Reasoning range</span>
      </div>
      <div className="ranking-axis ranking-grid" aria-hidden="true">
        <div ref={ref} className="ranking-ticks">{ticks.map((tick) => <span key={tick} style={{ left: `${position(tick)}%` }}>{formatTick(tick, metric)}</span>)}</div>
      </div>
      <div className="ranking-rows">
        {barGroups(rows, grouped, order, end).map((group, index) => {
          const configurations = group.rows.toSorted((a, b) => (a.value - b.value) * (order === 'desc' ? -1 : 1));
          const best = configurations[0]!;
          const overlap = overlapping(group.rows, pixels);
          const levels = `${group.rows.length} ${group.rows.length === 1 ? 'configuration' : 'configurations'}`;
          const expanded = open === group.id;
          const selected = group.rows.find((row) => row.id === pinned?.id);
          const [zero, tip] = [position(0), position(best.value)];
          return (
            <div key={group.id} className="ranking-model" style={{ '--model-color': modelColor(best) }}>
              <button
                className="ranking-row ranking-grid"
                aria-label={`${best.name}, rank ${index + 1}, ${metrics[metric].label}. ${extreme} ${formatModelValue(best, metric)}. ${levels}, range ${format(group.minimum, metric)} to ${format(group.maximum, metric)}. ${overlap ? `${overlap} configurations overlap visually. ` : ''}${expanded ? 'Hide' : 'Show'} configurations.`}
                data-highlighted={(!pinned && family === best.family) || undefined}
                {...familyPreview(best.family, selection)}
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? null : group.id)}
              >
                <span className="ranking-name">
                  <span className="ranking-number">{index + 1}</span>
                  <Logo model={best} size={19} />
                  <span>
                    {shortName(best)}
                    <small>{grouped ? levels : capitalize(best.effortLabel)}</small>
                    {metric === 'cost' && best.taskPricing?.basis === 'api-fallback' && <small>API fallback</small>}
                  </span>
                </span>
                <span className="ranking-plot" aria-hidden="true">
                  {ticks.map((tick) => <span className={tick === 0 ? 'ranking-gridline ranking-zero' : 'ranking-gridline'} key={tick} style={{ left: `${position(tick)}%` }} />)}
                  <span className={best.value < 0 ? 'ranking-bar ranking-negative' : 'ranking-bar'} style={{ left: `${Math.min(zero, tip)}%`, width: `${Math.abs(tip - zero)}%` }} />
                  <span className="ranking-range" style={{ left: `${position(group.minimum)}%`, width: `${position(group.maximum) - position(group.minimum)}%` }} />
                  {configurations.toReversed().map((row) => <span className={row === best ? 'ranking-dot ranking-best' : 'ranking-dot'} data-configuration={row.id} key={row.id} style={{ left: `${position(row.value)}%` }} />)}
                </span>
                <span className="ranking-value">
                  <span>
                    <b>{formatModelValue(best, metric)}</b>
                    {overlap > 0 && <small title="Show configurations to compare exact values.">{overlap} levels overlap</small>}
                  </span>
                  <ChevronDown size={14} aria-hidden="true" style={{ transform: expanded ? 'rotate(180deg)' : undefined }} />
                </span>
              </button>
              {expanded && (
                <div className="ranking-expanded" ref={reveal}>
                  <div className="ranking-configurations" role="group" aria-label={`${best.name} reasoning configurations`}>
                    {configurations.map((row) => (
                      <button key={row.id} aria-pressed={row === selected} onClick={() => togglePin(row.id)}>
                        <span>{capitalize(row.effortLabel)}</span>
                        <b>{formatModelValue(row, metric)}</b>
                      </button>
                    ))}
                  </div>
                  {selected && (
                    <aside key={selected.id} ref={reveal} aria-label="Selected configuration" className="ranking-inspector" tabIndex={-1}>
                      <ConfigurationDetails model={selected} metric={metric} rows={rows} pinned onClose={clear} />
                    </aside>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
