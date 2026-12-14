import { useEffect, useRef, useState } from 'preact/hooks';
import type { CSSProperties } from 'react';
import snapshot from 'virtual:benchmarks';
import { SiteHeader } from './SiteHeader';
import { Check, ChevronDown, Icon, Search } from './Icons';
import { X } from './IconsExtra';
import { Logo } from './Logo';
import { formatUtcDate } from './formatDate';
import { format, shortName } from './formatModel';
import { modelColor } from './model-presentation';
import './extra-colors';
import { linearScale } from './scales';
import { usePage } from './usePage';
import type { Model } from './data/schema';
import {
  advantage, choices, chooseEffort, comparisonMetrics, measurement, readPair, variants, writePairUrl,
  type ComparisonMetric, type Pair,
} from './comparison';
import './compare.css';

const labels = { tokens: 'Token efficiency', cost: 'Cost per task', intelligence: 'Intelligence', speed: 'Output speed' };
const units = { tokens: 'tokens/task', speed: 'tok/s', cost: '', intelligence: '' };

function effortLabel(model: Model) {
  const label = model.effortLabel;
  return model.effort === 'xhigh' ? 'XHigh' : label[0]!.toUpperCase() + label.slice(1);
}

function ModelPicker({ model, other, side, choose }: {
  model: Model;
  other: Model;
  side: string;
  choose: (next: Model) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState<string | null>(null);
  const rows = variants(model);
  const query = search?.trim().toLowerCase();
  const results = search === null ? [] : choices.filter((item) =>
    item.family !== other.family && (!query || `${item.name} ${item.labName}`.toLowerCase().includes(query)),
  );

  function pick(item: Model) {
    choose(chooseEffort(item, model.effort));
    dialog.current?.close();
  }

  return (
    <div className="compare-picker">
      <button className="compare-name" aria-label={`${side} model: ${model.name}`} aria-haspopup="dialog" onClick={() => {
        setSearch('');
        dialog.current?.showModal();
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
              {rows.map((row) => <option key={row.id} value={row.effort}>{effortLabel(row)}</option>)}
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
            <input type="search" placeholder="Search models or labs" aria-label="Search models or labs"
              value={search ?? ''} onChange={(event) => setSearch(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !('isComposing' in event && event.isComposing) && results[0]) pick(results[0]);
              }} />
            <button aria-label="Close" onClick={() => dialog.current?.close()}><X size={18} /></button>
          </div>
          <div className="compare-options">
            {search !== null && !results.length && <p role="status">No matching models</p>}
            {results.map((item) => (
              <button key={item.family} onClick={() => pick(item)} aria-current={item.family === model.family}>
                <Logo model={item} size={18} />
                {item.name}
                <small>{item.labName}</small>
              </button>
            ))}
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
  const series = pair.map(variants);
  const rows = series.flat().sort((a, b) => a.effortOrder - b.effortOrder);
  const levels = [...new Map(rows.map((row) => [row.effort, row])).values()];
  const values = rows.flatMap((row) => row[metric] ?? []);
  const y = linearScale([Math.min(...values), Math.max(...values)], [100, 0], { nice: true });
  const x = (row: Model) => 100 * levels.findIndex((level) => level.effort === row.effort) / (levels.length - 1);
  return (
    <div className="compare-chart" role="group" aria-label={`${labels[metric]} by reasoning effort`}>
      <div className="compare-key">
        {pair.map((model, index) => (
          <span key={model.family} className={`side-${index}`}><i />{shortName(model)}</span>
        ))}
      </div>
      <div className="compare-plot" data-dense={levels.length > 6}>
        {y.ticks(4).map((tick) => (
          <div key={tick} className="compare-y" style={{ top: `${y(tick)}%` }}>
            <span>{format(tick, metric)}</span>
          </div>
        ))}
        {levels.map((level) => (
          <div key={level.effort} className="compare-x" style={{ left: `${x(level)}%` }}>
            <span>{level.effort === 'none' ? 'None' : effortLabel(level)}</span>
          </div>
        ))}
        {series.map((models, index) => {
          // A missing measurement breaks the line. It is never a point at zero.
          const path = models.map((row, i) => row[metric] === null ? '' :
            `${models[i - 1]?.[metric] == null ? 'M' : 'L'}${x(row)} ${y(row[metric])}`).join(' ');
          return (
            <div key={pair[index]!.family} className={`side-${index}`}>
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <path d={path} fill="none" stroke="currentColor" strokeWidth={2} />
              </svg>
              {models.map((row) => {
                if (row[metric] === null) return null;
                const label = `${row.name}, ${row.effortLabel}, ${measurement(row[metric], metric)} ${units[metric]}`;
                return (
                  <button key={row.id} title={label} aria-label={label} aria-pressed={row === pair[index]}
                    style={{ left: `${x(row)}%`, top: `${y(row[metric])}%` }} onClick={() => choose(index, row)}>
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
  const [pair, setPair] = useState(() => readPair(location.search));
  const [open, setOpen] = useState<ComparisonMetric | null>(null);
  const [left, right] = pair;

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (['left', 'leftEffort', 'right', 'rightEffort'].some((key) => params.has(key))) {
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

  return (
    <>
      <a href="#compare" className="skip-link sr-only">Skip to comparison</a>
      <SiteHeader current="compare" />
      <div className="compare-workspace">
        <main id="compare" className="ws-main" tabIndex={-1} style={{
          '--left': modelColor(left),
          '--right': left.lab === right.lab ? 'var(--accent)' : modelColor(right),
        } as CSSProperties}>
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
                  <span className="compare-value">{measurement(model[metric], metric)}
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
          <span>API pricing · <time dateTime={snapshot.fetchedAt}>{formatUtcDate(snapshot.fetchedAt, 'short')}</time></span>
        </footer>
      </div>
    </>
  );
}
