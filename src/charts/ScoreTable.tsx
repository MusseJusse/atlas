import { formatModelValue, metricLabel, metrics, shortName, type Metric } from '../formatModel';
import { SvgLogo } from '../Logo';
import { modelColor } from '../model-presentation';
import { scoreHeaderHeight, scoreTableWidth, type ScatterGeometry } from './scatter-geometry';
import { familyPreview, type ChartSelection } from './selection';

/** What the axis measures and what the two dot styles mean. */
export function ScatterKey({ axis, table }: { axis: string; table: boolean }) {
  return (
    <>
      <div className="scatter-caption">{axis}</div>
      <div className="scatter-key">
        <span>Lower reasoning levels</span>
        <span>{table ? 'Highest shown in table' : 'Highest visible level'}</span>
      </div>
    </>
  );
}

/** Each model's highest visible level, beside wide plots and below narrow ones. */
export function ScoreTable({ geometry: { stacked, labels, rowHeight, bottom }, metric, selection }: {
  geometry: ScatterGeometry;
  metric: Metric;
  selection: ChartSelection;
}) {
  const { active, pinned, family } = selection;
  return (
    <div
      className={stacked ? 'score-table stacked' : 'score-table alongside'}
      role="group"
      aria-label="Highest visible reasoning level per model"
      style={stacked ? undefined : { width: scoreTableWidth, maxHeight: bottom }}
    >
      <div className="score-header" style={{ height: scoreHeaderHeight }}>
        <span>Model</span><span>Score</span><span>{metrics[metric].label.replace(' per task', '/task')}</span>
      </div>
      {labels.map((row) => {
        const value = formatModelValue(row, metric);
        const score = row.score.toFixed(2);
        const description = `${shortName(row)}, ${row.effortLabel}, score ${score}, ${metricLabel(row, metric)} ${value}`;
        return (
          <button
            key={row.id}
            className="score-row"
            style={{ '--ink': modelColor(row), height: stacked ? undefined : rowHeight }}
            data-label-family={row.family}
            data-active={family === row.family}
            data-endpoint={active ? active.id === row.id : family === row.family}
            title={description}
            aria-label={description}
            aria-pressed={pinned?.id === row.id}
            {...familyPreview(row.family, selection)}
            onClick={(event) => {
              if (stacked && pinned?.id !== row.id) event.currentTarget.closest('.chart-wrap')?.scrollIntoView({ block: 'start' });
              selection.togglePin(row.id);
            }}
          >
            <span className="score-model">
              <svg width="17" height="17" aria-hidden="true"><SvgLogo model={row} x={0} y={0} size={17} /></svg>
              <span>{shortName(row)}</span>
              {metric === 'cost' && row.taskPricing?.basis === 'api-fallback' && <small>API</small>}
            </span>
            <b>{score}</b>
            <span>{value}</span>
          </button>
        );
      })}
    </div>
  );
}
