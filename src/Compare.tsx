import { useEffect, useRef, useState } from 'preact/hooks';
import type { CSSProperties } from 'react';
import snapshot from 'virtual:benchmarks';
import { SiteHeader } from './SiteHeader';
import { Check, ChevronDown, Icon, Search } from './Icons';
import { X } from './IconsExtra';
import { Logo } from './Logo';
import { formatUtcDate } from './formatDate';
import { format, shortName } from './formatModel';
import { modelColor, modelColorPair } from './model-presentation';
import './extra-colors';
import { linearScale, logScale } from './scales';
import { effortGroup } from './data/efforts';
import { usePage } from './usePage';
import type { Model } from './data/schema';
import {
  advantage, choices, chooseEffort, comparisonMetrics, matchesSearch, modelMeasurement, readPair, variants, writePairUrl,
  type ComparisonMetric, type Pair,
} from './comparison';
import './compare.css';

const labels: Record<ComparisonMetric, string> = {
  tokens: 'Token efficiency',
  cost: 'Cost per task',
  intelligence: 'Intelligence',
  speed: 'Output speed',
  time: 'Time per task',
};
const units: Record<ComparisonMetric, string> = {
  tokens: 'tokens/task',
  speed: 'tok/s',
  cost: '',
  intelligence: '',
  time: '',
};
const logMetrics = new Set<ComparisonMetric>(['tokens', 'cost', 'time']);
const logTimeTicks = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400];

function effortLabel(model: Model) {
  const label = model.effortLabel;
  return model.effort === 'xhigh' ? 'XHigh' : label[0]!.toUpperCase() + label.slice(1);
}

function isNeutral(hex: string) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return Math.max(r, g, b) - Math.min(r, g, b) < 40;
}

function pairColors(left: Model, right: Model) {
  const [leftLight] = modelColorPair(left);
  const [rightLight] = modelColorPair(right);
  const needsContrast = left.lab === right.lab || (isNeutral(leftLight) && isNeutral(rightLight));
  return {
    '--left': modelColor(left),
    '--right': needsContrast
      ? (left.lab === 'meta' || left.lab === 'xai' ? 'light-dark(#b85212, #ff8b45)' : 'var(--accent)')
      : modelColor(right),
  } as CSSProperties;
}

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
  side: string;
  choose: (next: Model) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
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
    if (!results.length) return;
    let next = activeIndex;
    for (let step = 0; step < results.length; step++) {
      next = (next + direction + results.length) % results.length;
      if (!isDisabled(results[next]!)) {
        setActive(next);
        list.current?.querySelector<HTMLElement>(`#${CSS.escape(optionId(results[next]!.family))}`)
          ?.scrollIntoView({ block: 'nearest' });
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
    <div className="compare-picker">
      <button className="compare-name" aria-label={`${side} model: ${model.name}`} aria-haspopup="dialog" onClick={() => {
        setSearch('');
        setActive(0);
        dialog.current?.showModal();
        input.current?.focus();
      }}>
        <Logo model={model} size={26} />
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
          <div ref={list} id={listId} className="compare-options" role="listbox" aria-label={`${side} model choices`}>
            {search !== null && !results.length && <p role="status">No matching models</p>}
            {results.map((item, index) => {
              const disabled = isDisabled(item);
              const isSelected = item.family === model.family;
              return (
                <button key={item.family} id={optionId(item.family)} role="option" tabIndex={-1}
                  aria-selected={isSelected} aria-current={isSelected || undefined}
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
  const series = sameFamily ? [variants(left)] : pair.map(variants);
  const measuredRows = series.flat().filter((row) => row[metric] !== null).sort((a, b) => a.effortOrder - b.effortOrder);
  const levels = [...new Map(measuredRows.map((row) => [row.effort, row])).values()];
  const values = measuredRows.map((row) => row[metric]!);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const useLog = logMetrics.has(metric) && minVal > 0 && maxVal / minVal >= 3;
  const logMin = minVal / 1.18;
  const logMax = maxVal * 1.18;
  const y = useLog
    ? logScale([logMin, logMax], [100, 0])
    : linearScale([minVal, maxVal], [100, 0], { nice: true });
  const ticks = useLog ? pickLogTicks(y, y.ticks(4), metric, logMin, logMax) : y.ticks(4);
  const x = (row: Model) => levels.length > 1
    ? 100 * levels.findIndex((level) => level.effort === row.effort) / (levels.length - 1)
    : 50;

  function targetSideForSameFamily(row: Model) {
    if (row.id === left.id) return 0;
    if (row.id === right.id) return 1;
    const leftDist = Math.abs(row.effortOrder - left.effortOrder);
    const rightDist = Math.abs(row.effortOrder - right.effortOrder);
    return leftDist <= rightDist ? 0 : 1;
  }

  return (
    <div className="compare-chart" role="group" aria-label={`${labels[metric]} by reasoning effort`}>
      <div className="compare-key">
        {inspected ? (
          <span className={`side-${inspected.side} compare-readout`}>
            <i />
            <b>{shortName(inspected.row)}</b>
            <span>{effortLabel(inspected.row)}</span>
            <strong>{modelMeasurement(inspected.row, metric)}{units[metric] ? ` ${units[metric]}` : ''}</strong>
          </span>
        ) : (
          <>
            {pair.map((model, index) => (
              <span key={`${index}-${model.family}`} className={`side-${index}`}>
                <i />{shortName(model)}{sameFamily ? ` · ${effortLabel(model)}` : ''}
              </span>
            ))}
            {useLog && <span className="compare-scale">Log scale</span>}
          </>
        )}
      </div>
      <div className="compare-plot" data-same-family={sameFamily || undefined} data-dense={levels.length > 6 || undefined}>
        {ticks.map((tick) => (
          <div key={tick} className="compare-y" style={{ top: `${y(tick)}%` }}>
            <span>{format(tick, metric, true)}</span>
          </div>
        ))}
        {levels.map((level) => (
          <div key={level.effort} className="compare-x" style={{ left: `${x(level)}%` }}>
            <span>{effortLabel(level)}</span>
          </div>
        ))}
        {series.map((models, index) => {
          // A missing measurement breaks the line. It is never a point at zero.
          const path = models.map((row, i) => row[metric] === null ? '' :
            `${models[i - 1]?.[metric] == null ? 'M' : 'L'}${x(row)} ${y(row[metric])}`).join(' ');
          return (
            <div key={`${index}-${pair[index]!.family}`} className={sameFamily ? 'side-shared' : `side-${index}`}>
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <path d={path} fill="none" stroke="currentColor" strokeWidth={2} />
              </svg>
              {models.map((row) => {
                if (row[metric] === null) return null;
                const isLeft = row.id === left.id;
                const isRight = row.id === right.id;
                const selected = sameFamily ? (isLeft || isRight) : row.id === pair[index]!.id;
                const pointSide = sameFamily ? (isRight && !isLeft ? 1 : 0) : index;
                const xPos = x(row);
                const yPos = y(row[metric]);
                const otherSelected = pair[1 - pointSide]!;
                const sameColumn = !sameFamily && otherSelected.effort === row.effort && otherSelected[metric] !== null;
                const tagSide = !selected || !sameColumn || Math.abs(yPos - y(otherSelected[metric]!)) >= 24
                  ? ''
                  : pointSide === 0
                    ? (xPos > 0 ? ' left' : '')
                    : (xPos < 100 ? ' right' : '');
                const formatted = modelMeasurement(row, metric);
                const label = `${row.name}, ${effortLabel(row)}, ${formatted}${units[metric] ? ` ${units[metric]}` : ''}`;
                return (
                  <button key={row.id}
                    className={sameFamily ? (isLeft && isRight ? 'side-both' : isRight ? 'side-1' : 'side-0') : undefined}
                    aria-label={label} aria-pressed={selected}
                    style={{ left: `${xPos}%`, top: `${yPos}%` }}
                    onMouseEnter={() => setInspected({ row, side: pointSide })}
                    onMouseLeave={() => setInspected((cur) => cur?.row.id === row.id ? null : cur)}
                    onFocus={() => setInspected({ row, side: pointSide })}
                    onBlur={() => setInspected((cur) => cur?.row.id === row.id ? null : cur)}
                    onClick={() => choose(sameFamily ? targetSideForSameFamily(row) : index, row)}>
                    <i />
                    {selected && (
                      <span className={`compare-tag${tagSide}`} aria-hidden="true">
                        {modelMeasurement(row, metric, true)}
                      </span>
                    )}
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
  const [pair, setPair] = useState(() => readPair(location.search));
  const [open, setOpen] = useState<ComparisonMetric | null>(null);
  const [left, right] = pair;

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.has('left') || params.has('right')) {
      const normalized = writePairUrl(location.href, pair);
      if (normalized.href !== location.href) history.replaceState(null, '', normalized);
    }
  }, [pair]);

  useEffect(() => {
    const restore = () => setPair(readPair(location.search));
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);

  function update(next: Pair) {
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
        <main id="compare" className="ws-main" tabIndex={-1} style={pairColors(left, right)}>
          <h1 className="sr-only">Compare models</h1>
          <div className="compare-pair">
            <ModelPicker model={left} other={right} side="Left" choose={(model) => choose(0, model)} />
            <button className="compare-swap" aria-label="Swap models" onClick={() => update([right, left])}>
              <Icon size={19}><path d="M3 8h17l-4-4M21 16H4l4 4" /></Icon>
            </button>
            <ModelPicker model={right} other={left} side="Right" choose={(model) => choose(1, model)} />
          </div>
          {comparisonMetrics.map((metric) => {
            const { winner, text } = advantage(metric, left[metric], right[metric]);
            const expandable = pair.some((model) => variants(model).filter((row) => row[metric] !== null).length > 1);
            const expanded = expandable && open === metric;
            const Row = expandable ? 'button' : 'div';
            const stat = (model: Model, index: number) => (
              <span className={`compare-stat side-${index}${winner === index ? ' best' : ''}`}>
                <span className="sr-only">{model.name} </span>
                {model[metric] === null ? <small>Not measured</small> : <>
                  <span className="compare-value">{modelMeasurement(model, metric)}
                    {winner === index && <Check size={16} strokeWidth={3} aria-hidden="true" />}
                  </span>
                  {units[metric] && <small>{units[metric]}</small>}
                </>}
              </span>
            );
            return (
              <section key={metric} className="compare-row">
                <Row className="compare-score" aria-expanded={expandable ? expanded : undefined}
                  onClick={expandable ? () => setOpen(expanded ? null : metric) : undefined}>
                  {stat(left, 0)}
                  <span className="compare-metric">
                    <b>{labels[metric]}{expandable && <ChevronDown size={15} aria-hidden="true" />}</b>
                    {text && <span className={winner === null ? '' : `side-${winner}`}>
                      {winner !== null && <span className="sr-only">{pair[winner].name} </span>}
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
          <span><a href="https://artificialanalysis.ai/">Artificial Analysis</a> · Intelligence Index</span>
          <span>
            <a href={benchmarkHref}>Open in Benchmarks</a> · API pricing · <time dateTime={snapshot.fetchedAt}>{formatUtcDate(snapshot.fetchedAt, 'short')}</time>
          </span>
        </footer>
      </div>
    </>
  );
}
