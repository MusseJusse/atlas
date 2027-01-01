import { useState } from 'preact/hooks';
import { nearestEffort, measurement, variants, type ComparisonMetric, type Pair, type Side } from './comparison';
import { capitalize, formatTick, metrics, shortName } from './formatModel';
import { useElementSize } from './hooks';
import type { Model } from './models';
import { axisTicks, linearScale, logScale, niceDomain } from './scales';

export function effortName({ effortLabel }: Model) {
  return capitalize(effortLabel).replace('Xhigh', 'XHigh');
}

/** One metric across every reasoning level of both models. Two levels of one model share a line. */
export function EffortChart({ pair, names, metric, choose }: {
  pair: Pair;
  names: readonly string[];
  metric: ComparisonMetric;
  choose: (side: Side, model: Model) => void;
}) {
  const [inspected, setInspected] = useState<Model | null>(null);
  const { ref, width, height } = useElementSize();
  const [left, right] = pair;
  const shared = left.family === right.family;
  const series = [...new Set(pair.map(variants))].map((rows) => rows.flatMap((row) => (row[metric] === null ? [] : [{ row, value: row[metric] }])));
  const points = series.flat().sort((a, b) => a.row.effortOrder - b.row.effortOrder);
  const levels = [...new Map(points.map(({ row }) => [row.effort, effortName(row)]))];
  // "Non-reasoning" is long enough that six levels already need two rows of labels on a phone.
  const dense = levels.length > (levels.some(([effort]) => effort === 'none') ? 5 : 6);
  const values = points.map((point) => point.value);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const log = metric !== 'intelligence' && low > 0 && high / low >= 3;
  const y = log ? logScale([low / 1.18, high * 1.18], [100, 0]) : linearScale(niceDomain([low, high], 3), [100, 0]);
  const spaced = (ticks: number[]) => {
    let edge = Infinity;
    return ticks.filter((tick) => {
      const clear = edge - y(tick) >= 18;
      if (clear) edge = y(tick);
      return clear;
    });
  };
  const levelX = (effort: string) => (levels.length > 1 ? (100 * levels.findIndex(([id]) => id === effort)) / (levels.length - 1) : 50);

  /** The side a point belongs to. On a shared line, that's the side already closest to it. */
  function sideOf(row: Model): Side {
    return shared ? (nearestEffort(pair, row.effortOrder) === left ? 0 : 1) : row.family === left.family ? 0 : 1;
  }
  /** Two models with nearly the same value sit side by side, so both can be pressed. */
  function pointX({ row, value }: { row: Model; value: number }) {
    const rival = points.find((point) => point.row.effort === row.effort && point.row.family !== row.family);
    const collides = rival && (Math.abs(y(value) - y(rival.value)) * height) / 100 < 20;
    return levelX(row.effort) + (collides ? ((sideOf(row) === 0 ? -9 : 9) * 100) / width : 0);
  }

  /** A level without a measurement breaks the line, so the chart never implies a value there. */
  function followsGap(line: readonly { row: Model }[], index: number) {
    const row = line[index]!.row;
    const levels = variants(row);
    return levels[levels.indexOf(row) - 1] !== line[index - 1]?.row || index === 0;
  }

  return (
    <div className="compare-chart" role="group" aria-label={`${metrics[metric].label} by reasoning effort`}>
      <div className="compare-key">
        <span>{metrics[metric].label} by effort{log && ' · log scale'}</span>
        <div className="compare-legend">
          {inspected ? (
            <span className={`side-${sideOf(inspected)} compare-readout`}>
              <i /><b>{shortName(inspected)}</b>{effortName(inspected)}<strong>{measurement(inspected[metric], metric)}</strong>
            </span>
          ) : names.map((name, side) => <span key={side} className={`side-${side}`}><i />{name}</span>)}
        </div>
      </div>
      <div ref={ref} className="compare-plot" data-dense={dense || undefined}>
        {axisTicks(y, metric, 5, spaced).map((tick) => (
          <div key={tick} className="compare-y" style={{ top: `${y(tick)}%` }}><span>{formatTick(tick, metric)}</span></div>
        ))}
        {levels.map(([effort, label], index) => (
          <div key={effort} className="compare-x" style={{ left: `${levelX(effort)}%` }} data-stagger={index % 2 === 1 || undefined}
            data-selected={pair.some((model) => model.effort === effort && model[metric] !== null) || undefined}>
            <span>{label}</span>
          </div>
        ))}
        {series.map((line, index) => (
          <div key={index} className={shared ? 'side-shared' : `side-${index}`}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path d={line.map((point, i) => `${followsGap(line, i) ? 'M' : 'L'}${pointX(point)} ${y(point.value)}`).join(' ')} fill="none" stroke="currentColor" strokeWidth={2.4} />
            </svg>
            {line.map((point) => {
              const { row, value } = point;
              const inspect = () => setInspected(row);
              const leave = () => setInspected(null);
              return (
                <button key={row.id} className={`side-${sideOf(row)}`} aria-pressed={pair.includes(row)}
                  aria-label={`${row.name}, ${effortName(row)}, ${measurement(value, metric)}`} style={{ left: `${pointX(point)}%`, top: `${y(value)}%` }}
                  onMouseEnter={inspect} onMouseLeave={leave} onFocus={inspect} onBlur={leave} onClick={() => choose(sideOf(row), row)}>
                  <i />
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
