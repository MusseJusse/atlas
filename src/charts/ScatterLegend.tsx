import { SvgLogo } from '../Logo';
import { formatModelValue, metrics, shortName, type Metric } from '../formatModel';
import { modelColor } from '../model-presentation';
import { taskCostLabel } from '../pricing-store';
import { isActiveEndpoint, type Interactions } from './interactions';
import { scoreHeaderHeight, scoreTableWidth, type ScatterGeometry } from './scatter-geometry';

export function ScatterLegend({
  geometry,
  metric,
  linear,
  labels,
  subscription,
  hideKey = false,
  interactions,
}: {
  geometry: ScatterGeometry;
  metric: Metric;
  linear: boolean;
  labels: boolean;
  subscription: boolean;
  hideKey?: boolean;
  interactions: Interactions;
}) {
  const { stacked, right, left, rowHeight } = geometry;
  const activeFamily = interactions.activeModel?.family ?? interactions.highlighted;
  const plotWidth = stacked ? undefined : { marginLeft: left, width: right - left };
  const axis = metric === 'cost'
    ? subscription ? 'Estimated subscription cost per task' : 'API cost per task'
    : metrics[metric].label;
  return (
    <>
      {!hideKey && (
        <>
          <div className="scatter-caption" style={plotWidth}>
            {axis} · {linear ? 'linear' : 'log'} scale
          </div>
          <div className="scatter-key" style={plotWidth}>
            <span>Lower reasoning levels</span>
            <span>{labels ? 'Highest shown in table' : 'Highest visible level'}</span>
          </div>
        </>
      )}
      {labels && (
        <div
          className={stacked ? 'score-table stacked' : 'score-table alongside'}
          role="group"
          aria-label="Highest visible reasoning level per model"
          style={stacked ? undefined : { width: scoreTableWidth, maxHeight: geometry.bottom }}
        >
          <div className="score-header" style={{ height: scoreHeaderHeight }}>
            <span>Model</span><span>Score</span><span>{metrics[metric].label.replace(' per task', '/task')}</span>
          </div>
          {geometry.labels.map((row) => {
            const name = shortName(row);
            const value = formatModelValue(row, metric);
            const score = row.score.toFixed(2);
            const fallback = metric === 'cost' && row.taskPricing?.basis === 'api-fallback';
            const description = `${name}, ${row.effortLabel}, score ${score}, ${metric === 'cost' ? taskCostLabel(row) : axis} ${value}`;
            const style = { '--ink': modelColor(row), height: stacked ? undefined : rowHeight };
            return (
              <button
                key={row.id}
                className="score-row"
                style={style}
                data-label-family={row.family}
                data-active={activeFamily === row.family}
                data-endpoint={isActiveEndpoint(interactions, row)}
                title={description}
                aria-label={description}
                aria-pressed={interactions.pinned?.id === row.id}
                onPointerEnter={(event) => { if (event.pointerType === 'mouse') interactions.highlight(row.family); }}
                onPointerLeave={() => interactions.highlight(null)}
                onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) interactions.highlight(row.family); }}
                onBlur={() => interactions.highlight(null)}
                onClick={(event) => {
                  if (stacked && interactions.pinned?.id !== row.id) {
                    event.currentTarget.closest('.chart-wrap')?.scrollIntoView({ block: 'start' });
                  }
                  interactions.togglePin(row);
                }}
              >
                <span className="score-model">
                  <svg width="17" height="17" aria-hidden="true"><SvgLogo model={row} x={0} y={0} size={17} /></svg>
                  <span>{name}</span>
                  {fallback && <small>API</small>}
                </span>
                <b>{score}</b>
                <span>{value}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
