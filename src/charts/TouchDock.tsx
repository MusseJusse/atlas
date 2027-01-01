import { useState } from 'preact/hooks';
import type { KeyboardEvent, TouchEvent } from 'react';
import { BottomSheet } from '../BottomSheet';
import { reasoningLabel } from '../data/efforts';
import type { Model } from '../data/schema';
import { formatModelValue, metricLabel, metrics, shortName, type ResourceMetric } from '../formatModel';
import { Icon, X } from '../Icons';
import { Logo } from '../Logo';
import { textColor } from '../model-presentation';
import { compareHref, pageLink } from '../pages';
import { ConfigurationDetails } from './ConfigurationDetails';
import { priceBasis, shortEffort, touchInsight } from './insight';
import type { ScatterGeometry, ScatterPoint, ScatterRow } from './scatter-geometry';
import { ScatterKey } from './ScoreTable';
import type { ChartSelection } from './selection';
import { cycleCluster, tick } from './touch';

const iconProps = { size: 16, strokeWidth: 1.9, 'aria-hidden': true } as const;

/** A strip of fixed height above the phone scatter plot, so selecting a point never moves the chart. */
export function TouchDock({ geometry, cluster, metric, rows, axis, table, selection }: {
  geometry: ScatterGeometry;
  cluster: readonly ScatterPoint[];
  metric: ResourceMetric;
  rows: readonly Model[];
  axis: string;
  table: boolean;
  selection: ChartSelection;
}) {
  const { active, pinned, current, clear } = selection;
  const [detailsOpen, setDetailsOpen] = useState(false);
  if (!active) return <div className="touch-dock"><div className="touch-dock-idle"><ScatterKey axis={axis} table={table} /></div></div>;

  const insight = touchInsight(active, rows, metric);
  const levels = geometry.series.flatMap((line) => (line.family === active.family ? line.rows : []));
  const estimated = metric === 'cost' && active.taskPricing;
  return (
    <div className="touch-dock" data-active="true" data-scrubbing={current.kind === 'scrub' || undefined}>
      <aside className="touch-dock-active" data-placement="above" aria-label="Selected configuration" tabIndex={pinned ? 0 : undefined}>
        <div className="touch-dock-top">
          <div className="touch-dock-model">
            <Logo model={active} size={17} />
            <strong style={{ color: textColor(active) }}>{shortName(active)}</strong>
          </div>
          <span className="touch-dock-score" title={metrics.intelligence.label}>{active.intelligence?.toFixed(2)}</span>
          <span className="touch-dock-metric" title={metricLabel(active, metric)}>{estimated && `${priceBasis(active)} `}{formatModelValue(active, metric)}</span>
          {insight && (
            <>
              <span className="touch-dock-peer"><span title={insight.peer}>vs {insight.peer}</span></span>
              <span className="touch-dock-delta">{insight.score}</span>
              <span className="touch-dock-delta" data-tone={insight.resource.tone}>{insight.resource.text}</span>
            </>
          )}
          {pinned && (
            <div className="touch-dock-actions">
              <button className="touch-dock-icon-btn" aria-label="Configuration details" aria-haspopup="dialog" aria-expanded={detailsOpen} onClick={() => setDetailsOpen(true)}>
                <Icon {...iconProps}><circle cx="12" cy="12" r="9.5" /><path d="M12 16v-4.5M12 8h.01" /></Icon>
              </button>
              <button className="touch-dock-icon-btn" aria-label="Clear selected configuration" onClick={clear}><X size={16} aria-hidden="true" /></button>
            </div>
          )}
        </div>
        <div className="touch-dock-bottom">
          {levels.length > 1
            ? <EffortTrack levels={levels} active={active} metric={metric} selection={selection} />
            : (
              <div className="touch-dock-single">
                <span>{reasoningLabel(active)}</span>
                <span aria-hidden="true">·</span>
                {metric === 'cost'
                  ? <span>Tokens: <b>{formatModelValue(active, 'tokensTotal')}</b></span>
                  : <span>Cost: <b>{formatModelValue(active, 'cost')}</b></span>}
              </div>
            )}
          {cluster.length > 1 && <ClusterButton cluster={cluster} selection={selection} />}
          {pinned && (
            <a {...pageLink(compareHref(pinned))} className="touch-dock-icon-btn" aria-label={`Compare ${pinned.name}`}>
              <Icon {...iconProps}><path d="M4 8h15l-3.5-3.5M20 16H5l3.5 3.5" /></Icon>
            </a>
          )}
        </div>
        {detailsOpen && pinned && (
          <BottomSheet label="Configuration details" onClose={() => setDetailsOpen(false)}>
            {(close) => (
              <div className="px-4 pt-4 pb-[calc(20px+env(safe-area-inset-bottom))]">
                <ConfigurationDetails model={pinned} metric={metric} rows={rows} pinned onClose={close} />
              </div>
            )}
          </BottomSheet>
        )}
      </aside>
    </div>
  );
}

/** Steps through models whose points overlap. */
function ClusterButton({ cluster, selection }: { cluster: readonly ScatterPoint[]; selection: ChartSelection }) {
  return (
    <button className="touch-cluster-btn" aria-label={`Next of ${cluster.length} overlapping models`} onClick={() => cycleCluster(cluster, selection)}>
      <span className="touch-cluster-pill">
        {cluster.findIndex((point) => point.row.family === selection.active?.family) + 1}/{cluster.length}
        <Icon size={12} strokeWidth={2.1} aria-hidden="true"><path d="m7 4-3 3 3 3M4 7h11a4 4 0 0 1 4 4" /><path d="m17 20 3-3-3-3M20 17H9a4 4 0 0 1-4-4" /></Icon>
      </span>
    </button>
  );
}

/** Reasoning levels as one segmented control. Tap a level, slide across them, or use the arrow keys. */
function EffortTrack({ levels, active, metric, selection }: {
  levels: readonly ScatterRow[];
  active: Model;
  metric: ResourceMetric;
  selection: ChartSelection;
}) {
  function choose(row: ScatterRow | undefined) {
    if (!row || row.id === active.id) return;
    selection.select({ kind: 'pin', id: row.id });
    tick();
  }
  function slide(event: TouchEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const index = Math.floor(((event.touches[0]!.clientX - box.left) / box.width) * levels.length);
    choose(levels[Math.max(0, Math.min(levels.length - 1, index))]);
  }
  function step(event: KeyboardEvent<HTMLDivElement>) {
    const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    const index = levels.findIndex((row) => row.id === active.id) + offset;
    if (!offset || !levels[index]) return;
    event.preventDefault();
    choose(levels[index]);
    event.currentTarget.querySelectorAll('button')[index]?.focus({ preventScroll: true });
  }
  return (
    <div className="touch-effort-track" role="group" aria-label={`${shortName(active)} reasoning levels`} onTouchMove={slide} onKeyDown={step}>
      {levels.map((row) => (
        <button key={row.id} className="touch-effort-btn" aria-pressed={row.id === active.id}
          aria-label={`${reasoningLabel(row)}, score ${row.score.toFixed(2)}, ${formatModelValue(row, metric)}`} onClick={() => choose(row)}>
          <span className="touch-effort-pill">{shortEffort(row)}</span>
        </button>
      ))}
    </div>
  );
}
