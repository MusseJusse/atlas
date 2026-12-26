import { useEffect, useRef, useState } from 'preact/hooks';
import snapshot from 'virtual:benchmarks';
import { SiteHeader } from './SiteHeader';
import { ChevronDown, Icon, Search } from './Icons';
import { X } from './IconsExtra';
import { Logo } from './Logo';
import { matchesSearch } from './model-presentation';
import { formatUtcDate } from './formatDate';
import { format, formatTick, shortName } from './formatModel';
import { useChartSize } from './useChartSize';
import { linearScale, logScale } from './scales';
import { effortGroup } from './data/efforts';
import { usePage } from './usePage';
import type { Model } from './data/schema';
import {
  advantage, choices, chooseEffort, comparisonMetrics, costGap, measurement, modelParam, readPair, scoreGap, variants, writePairUrl,
  type ComparisonMetric, type Pair,
} from './comparison';
import { hasCompareQueryParams, readSavedPreferences, saveComparePreference } from './preferences';
import './compare.css';

const labels: Record<ComparisonMetric, string> = {
  tokens: 'Tokens per task',
  cost: 'Cost per task',
  intelligence: 'Intelligence',
  time: 'Time per task',
};
const logMetrics = new Set<ComparisonMetric>(['tokens', 'cost', 'time']);
const logTimeTicks = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400];

function effortLabel(model: Model) {
  const label = model.effortLabel;
  return model.effort === 'xhigh' ? 'XHigh' : label[0]!.toUpperCase() + label.slice(1);
}

function comparisonNames([left, right]: Pair) {
  if (left.family === right.family) return [effortLabel(left), effortLabel(right)];
  const names = [left, right].map((model) => shortName(model)
    .replace(/^GPT-[\d.]+ (?=[A-Za-z])/, '')
    .replace(/^(Opus|Fable|Haiku|Sonnet) [\d.]+$/, '$1'));
  return names[0] === names[1] ? [shortName(left), shortName(right)] : names;
}

function ComparisonSummary({ pair }: { pair: Pair }) {
  const [left, right] = pair;
  const names = comparisonNames(pair);
  const cost = advantage('cost', left.cost, right.cost);
  const score = advantage('intelligence', left.intelligence, right.intelligence);
  if (left.id === right.id) return null;
  const gap = left.intelligence !== null && right.intelligence !== null
    ? scoreGap(left.intelligence, right.intelligence)
    : null;

  return (
    <p className="compare-summary" aria-live="polite">
      {cost.winner !== null && left.cost !== null && right.cost !== null ? (
        <span className={`side-${cost.winner}`}>
          {names[cost.winner]} costs <b>{costGap(left.cost, right.cost)} less</b> per task.
        </span>
      ) : cost.text && <span>Both cost {measurement(left.cost, 'cost')} per task.</span>}
      {score.winner !== null && gap !== null ? (
        <span className={`side-${score.winner}`}>
          {names[score.winner]} leads by <b>{gap} {gap === '1.0' ? 'point' : 'points'}</b> on intelligence.
        </span>
      ) : score.text && <span>Both score {measurement(left.intelligence, 'intelligence')} on intelligence.</span>}
    </p>
  );
}

const contours = Array.from({ length: 22 }, (_, i) =>
  `M-10 ${16 + i * 6.3} C70 ${8 + i * 4.1} 53 ${151 + i * 1.1} 161 ${106 + i * 3.2} S243 ${103 + i * 5.2} 337 ${12 + i * 6.8}`
).join(' ');

function pickLogTicks(scale: (value: number) => number, rawTicks: number[], metric: ComparisonMetric, min: number, max: number) {
  const candidates = metric === 'time'
    ? logTimeTicks.filter((tick) => tick >= min && tick <= max)
    : rawTicks.filter((tick) => {
        const mantissa = +(tick / 10 ** Math.floor(Math.log10(tick))).toFixed(6);
        return mantissa === 1 || mantissa === 2 || mantissa === 5;
      });
  const source = candidates.length >= 2 ? candidates : rawTicks;
  const kept: number[] = [];
  for (const tick of source) {
    const pos = scale(tick);
    if (pos < 2 || pos > 98) continue;
    if (kept.every((other) => Math.abs(scale(other) - pos) >= 18)) kept.push(tick);
  }
  return kept.length >= 2 ? kept : rawTicks.filter((_, i, arr) => i === 0 || i === arr.length - 1);
}

function ModelPicker({ model, other, side, choose }: {
  model: Model;
  other: Model;
  side: 'Left' | 'Right';
  choose: (next: Model) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const rows = variants(model);
  const otherSide = side === 'Left' ? 'right' : 'left';
  const results = search === null ? [] : choices.filter((item) => matchesSearch(item, search));
  const isDisabled = (item: Model) => item.family === other.family && variants(item).length === 1;
  const listId = `compare-options-${side.toLowerCase()}`;
  const optionId = (family: string) => `compare-opt-${side.toLowerCase()}-${family}`;

  const activeItem = results[active] && !isDisabled(results[active]!)
    ? results[active]!
    : results.find((item) => !isDisabled(item)) ?? null;
  const activeIndex = activeItem ? results.indexOf(activeItem) : -1;

  function moveActive(direction: 1 | -1) {
    let next = activeIndex;
    for (let step = 0; step < results.length; step++) {
      next = (next + direction + results.length) % results.length;
      if (!isDisabled(results[next]!)) {
        setActive(next);
        document.getElementById(optionId(results[next]!.family))?.scrollIntoView({ block: 'nearest' });
        return;
      }
    }
  }

  function pick(item: Model) {
    if (isDisabled(item)) return;
    choose(chooseEffort(item, model, item.family === other.family ? other.id : undefined));
    dialog.current?.close();
  }

  return (
    <div className={`compare-picker side-${side === 'Left' ? 0 : 1}`}>
      <svg className="compare-waves" aria-hidden="true" viewBox="0 0 320 148" preserveAspectRatio="none">
        <path d={contours} />
      </svg>
      <button className="compare-name" aria-label={`${side} model: ${model.name}`} aria-haspopup="dialog" onClick={() => {
        setSearch('');
        setActive(0);
        dialog.current?.showModal();
        input.current?.focus();
      }}>
        <Logo model={model} size={26} tint />
        <span>{shortName(model)}</span>
        <ChevronDown size={16} />
      </button>
      <label className="compare-effort">
        {effortLabel(model)}{!['default', 'none'].includes(model.effort) && ' effort'}
        {rows.length > 1 && (
          <>
            <ChevronDown size={14} />
            <select aria-label={`${side} reasoning effort`} value={model.effort}
              onChange={(event) => choose(rows[event.currentTarget.selectedIndex]!)}>
              {rows.map((row) => <option key={row.id} value={row.effort} disabled={row.id === other.id}>{effortLabel(row)}</option>)}
            </select>
          </>
        )}
      </label>
      <dialog ref={dialog} className="compare-search" aria-label={`Choose ${side.toLowerCase()} model`}
        onClose={() => setSearch(null)}
        onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
        <div>
          <div className="compare-query">
            <Search size={18} />
            <input ref={input} type="search" role="combobox" aria-expanded={search !== null}
              aria-controls={listId} aria-autocomplete="list"
              aria-activedescendant={activeItem ? optionId(activeItem.family) : undefined}
              placeholder="Search models or labs" aria-label="Search models or labs"
              value={search ?? ''} onChange={(event) => {
                setSearch(event.currentTarget.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  moveActive(1);
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  moveActive(-1);
                } else if (event.key === 'Enter' && !('isComposing' in event && event.isComposing) && activeItem) {
                  event.preventDefault();
                  pick(activeItem);
                }
              }} />
            <button aria-label="Close" onClick={() => dialog.current?.close()}><X size={18} /></button>
          </div>
          <div id={listId} className="compare-options" role="listbox" aria-label={`${side} model choices`}>
            {search !== null && !results.length && <p role="status">No matching models</p>}
            {results.map((item, index) => {
              const disabled = isDisabled(item);
              const isSelected = item.family === model.family;
              return (
                <button key={item.family} id={optionId(item.family)} role="option" tabIndex={-1}
                  aria-selected={isSelected}
                  data-active={index === activeIndex || undefined}
                  disabled={disabled}
                  onMouseMove={() => { if (!disabled && active !== index) setActive(index); }}
                  onClick={() => pick(item)}>
                  <Logo model={item} size={18} />
                  <span>{item.name}</span>
                  <small>{disabled ? `On ${otherSide}` : item.labName}</small>
                </button>
              );
            })}
          </div>
        </div>
      </dialog>
    </div>
  );
}

type ChartProps = {
  pair: Pair;
  metric: ComparisonMetric;
  choose: (index: number, next: Model) => void;
};

function EffortChart({ pair, metric, choose }: ChartProps) {
  const [inspected, setInspected] = useState<{ row: Model; side: number } | null>(null);
  const [left, right] = pair;
  const sameFamily = left.family === right.family;
  const names = comparisonNames(pair);
  const { ref, width, height } = useChartSize();
  const series = sameFamily ? [variants(left)] : pair.map(variants);
  const measuredRows = series.flat().filter((row) => row[metric] !== null).sort((a, b) => a.effortOrder - b.effortOrder);
  const levels = [...new Map(measuredRows.map((row) => [row.effort, row])).values()];
  const dense = levels.length > 6 || (levels.length === 6 && levels.some((row) => row.effort === 'none'));
  const values = measuredRows.map((row) => row[metric]!);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const useLog = logMetrics.has(metric) && minVal > 0 && maxVal / minVal >= 3;
  const logMin = minVal / 1.18;
  const logMax = maxVal * 1.18;
  const y = useLog
    ? logScale([logMin, logMax], [100, 0])
    : linearScale([minVal, maxVal], [100, 0], { nice: 3 });
  const ticks = useLog ? pickLogTicks(y, y.ticks(4), metric, logMin, logMax) : y.ticks(4);
  const x = (row: Model) => levels.length > 1
    ? 100 * levels.findIndex((level) => level.effort === row.effort) / (levels.length - 1)
    : 50;

  // Offset only close pairs, using the same coordinate for each marker and its line.
  function pointX(row: Model, side: number) {
    const position = x(row);
    if (sameFamily || !width || row[metric] === null) return position;
    const other = series[1 - side]?.find((model) => model.effort === row.effort);
    if (other?.[metric] == null || Math.abs(y(row[metric]) - y(other[metric])) * height / 100 >= 20) return position;
    return position + (side === 0 ? -9 : 9) * 100 / width;
  }

  function targetSideForSameFamily(row: Model) {
    if (row.id === left.id) return 0;
    if (row.id === right.id) return 1;
    const leftDist = Math.abs(row.effortOrder - left.effortOrder);
    const rightDist = Math.abs(row.effortOrder - right.effortOrder);
    return leftDist <= rightDist ? 0 : 1;
  }

  /** One model fills both sides, so a point's side depends on the current pair rather than its line. */
  function pointSide(row: Model, index: number) {
    if (!sameFamily) return index;
    return row.id === right.id && row.id !== left.id ? 1 : 0;
  }

  return (
    <div className="compare-chart" role="group" aria-label={`${labels[metric]} by reasoning effort`}>
      <div className="compare-key">
        <span>{labels[metric]} by effort{useLog && ' · log scale'}</span>
        <div className="compare-legend">
          {inspected ? (
            <span className={`side-${pointSide(inspected.row, inspected.side)} compare-readout`}>
              <i />
              <b>{shortName(inspected.row)}</b>
              {effortLabel(inspected.row)}
              <strong>{measurement(inspected.row[metric], metric)}</strong>
            </span>
          ) : names.map((name, index) => (
            <span key={index} className={`side-${index}`}><i />{name}</span>
          ))}
        </div>
      </div>
      <div ref={ref} className="compare-plot" data-dense={dense || undefined}>
        {ticks.map((tick) => (
          <div key={tick} className="compare-y" style={{ top: `${y(tick)}%` }}>
            <span>{metric === 'cost' && tick >= 0.01 && tick < 1 ? format(tick, metric) : formatTick(tick, metric)}</span>
          </div>
        ))}
        {levels.map((level, index) => (
          <div key={level.effort} className="compare-x" style={{ left: `${x(level)}%` }}
            data-selected={pair.some((model) => model.effort === level.effort && model[metric] !== null) || undefined}
            data-stagger={index % 2 === 1 || undefined}>
            <span>{effortLabel(level)}</span>
          </div>
        ))}
        {series.map((models, index) => {
          // A missing measurement breaks the line. It is never a point at zero.
          const path = models.map((row, i) => row[metric] === null ? '' :
            `${models[i - 1]?.[metric] == null ? 'M' : 'L'}${pointX(row, index)} ${y(row[metric])}`).join(' ');
          return (
            <div key={`${index}-${pair[index]!.family}`} className={sameFamily ? 'side-shared' : `side-${index}`}>
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <path d={path} fill="none" stroke="currentColor" strokeWidth={2.4} />
              </svg>
              {models.map((row) => {
                if (row[metric] === null) return null;
                const isLeft = row.id === left.id;
                const isRight = row.id === right.id;
                const selected = sameFamily ? (isLeft || isRight) : row.id === pair[index]!.id;
                const formatted = measurement(row[metric], metric);
                const label = `${row.name}, ${effortLabel(row)}, ${formatted}`;
                return (
                  <button key={row.id}
                    className={sameFamily ? (isLeft && isRight ? 'side-both' : isRight ? 'side-1' : 'side-0') : undefined}
                    aria-label={label} aria-pressed={selected}
                    style={{ left: `${pointX(row, index)}%`, top: `${y(row[metric])}%` }}
                    onMouseEnter={() => setInspected({ row, side: index })}
                    onMouseLeave={() => setInspected((cur) => cur?.row.id === row.id ? null : cur)}
                    onFocus={() => setInspected({ row, side: index })}
                    onBlur={() => setInspected((cur) => cur?.row.id === row.id ? null : cur)}
                    onClick={() => choose(sameFamily ? targetSideForSameFamily(row) : index, row)}>
                    <i />
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Compare() {
  usePage('Atlas · Compare models');
  const shouldSyncUrl = useRef(false);
  const [pair, setPair] = useState(() => {
    const saved = hasCompareQueryParams(location.search) ? undefined : readSavedPreferences().compare;
    const resolved = readPair(location.search, saved);
    if (saved) {
      const defaults = readPair('?page=compare');
      shouldSyncUrl.current = resolved[0].id !== defaults[0].id || resolved[1].id !== defaults[1].id;
    }
    return resolved;
  });
  const [open, setOpen] = useState<ComparisonMetric | null>(null);
  const [left, right] = pair;

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.has('left') || params.has('right') || shouldSyncUrl.current) {
      shouldSyncUrl.current = false;
      const normalized = writePairUrl(location.href, pair);
      if (normalized.href !== location.href) history.replaceState(null, '', normalized);
    }
  }, [pair]);

  useEffect(() => {
    const restore = () => {
      const saved = hasCompareQueryParams(location.search) ? undefined : readSavedPreferences().compare;
      const resolved = readPair(location.search, saved);
      if (saved) {
        const defaults = readPair('?page=compare');
        shouldSyncUrl.current = resolved[0].id !== defaults[0].id || resolved[1].id !== defaults[1].id;
      }
      setPair(resolved);
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);

  function update(next: Pair) {
    saveComparePreference({ left: modelParam(next[0]), right: modelParam(next[1]) });
    history.replaceState(null, '', writePairUrl(location.href, next));
    setPair(next);
  }

  function choose(index: number, model: Model) {
    update(index === 0 ? [model, right] : [left, model]);
  }

  const benchmarkFamilies = left.family === right.family ? left.family : `${left.family},${right.family}`;
  const shownGroups = new Set(pair.map((model) => effortGroup(model.effort)));
  const hiddenGroups = ['none', 'max'].filter((group) => !shownGroups.has(group));
  const benchmarkHref = `/?selected=${benchmarkFamilies}${hiddenGroups.length < 2 ? `&excluded=${hiddenGroups.join(',')}` : ''}`;

  return (
    <>
      <a href="#compare" className="skip-link sr-only">Skip to comparison</a>
      <SiteHeader current="compare" />
      <div className="compare-workspace">
        <main id="compare" className="ws-main" tabIndex={-1}>
          <h1 className="sr-only">Compare models</h1>
          <div className="compare-pair">
            <ModelPicker model={left} other={right} side="Left" choose={(model) => choose(0, model)} />
            <button className="compare-swap" aria-label="Swap models" onClick={() => update([right, left])}>
              <Icon size={19}><path d="M3 8h17l-4-4M21 16H4l4 4" /></Icon>
            </button>
            <ModelPicker model={right} other={left} side="Right" choose={(model) => choose(1, model)} />
          </div>
          <ComparisonSummary pair={pair} />
          {comparisonMetrics.map((metric) => {
            const { winner, text } = advantage(metric, left[metric], right[metric]);
            const expandable = pair.some((model) => variants(model).filter((row) => row[metric] !== null).length > 1);
            const expanded = expandable && open === metric;
            const Row = expandable ? 'button' : 'div';
            const stat = (model: Model, index: number) => (
              <span className={`compare-stat side-${index}${winner === index ? ' best' : ''}`}>
                <span className="sr-only">{model.name} {effortLabel(model)} </span>
                {model[metric] === null ? <small>Not measured</small> : measurement(model[metric], metric)}
              </span>
            );
            return (
              <section key={metric} className="compare-row" data-expanded={expanded || undefined}>
                <Row className="compare-score" aria-expanded={expandable ? expanded : undefined}
                  onClick={expandable ? () => setOpen(expanded ? null : metric) : undefined}>
                  {stat(left, 0)}
                  <span className="compare-metric">
                    <b>
                      {expandable && <Icon size={18} aria-hidden="true"><path d="M3 17 9 10 14 14 21 5M3 21h18" /></Icon>}
                      {labels[metric]}
                      {expandable && <ChevronDown size={15} aria-hidden="true" />}
                    </b>
                    {text && <span className={winner === null ? '' : `side-${winner}`}>
                      {winner !== null && <span className="sr-only">{pair[winner].name} {effortLabel(pair[winner])} </span>}
                      {winner === 0 && <Icon size={15}><path d="M20 12H4m7-7-7 7 7 7" /></Icon>}
                      {text}
                      {winner === 1 && <Icon size={15}><path d="M4 12h16m-7-7 7 7-7 7" /></Icon>}
                    </span>}
                  </span>
                  {stat(right, 1)}
                </Row>
                {expanded && <EffortChart pair={pair} metric={metric} choose={choose} />}
              </section>
            );
          })}
        </main>
        <footer className="ws-foot">
          <span>
            <a href="https://artificialanalysis.ai/">Artificial Analysis</a> · <time dateTime={snapshot.fetchedAt}>{formatUtcDate(snapshot.fetchedAt, 'short')}</time>
          </span>
          <a href={benchmarkHref}>Open in Benchmarks <Icon size={14} aria-hidden="true"><path d="M5 19 19 5M6 5h13v13" /></Icon></a>
        </footer>
      </div>
    </>
  );
}
