import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  advantage, choices, comparisonMetrics, measurement, modelParam, nearestEffort, pairHref, readPair, variants,
  type ComparisonMetric, type Pair, type Side,
} from './comparison';
import { effortGroup } from './data/efforts';
import { EffortChart, effortName } from './EffortChart';
import { formatUtcDate } from './formatDate';
import { metrics, shortName } from './formatModel';
import { useBackdropClose } from './hooks';
import { ChevronDown, Icon, Search, X } from './Icons';
import { Logo } from './Logo';
import { searchRank } from './model-presentation';
import { fetchedAt, type Model } from './models';
import { defaultExcluded, readPreferences, savePreferences } from './preferences';
import { SiteHeader } from './SiteHeader';
import './compare.css';

const contours = Array.from({ length: 22 }, (_, i) =>
  `M-10 ${16 + i * 6.3} C70 ${8 + i * 4.1} 53 ${151 + i * 1.1} 161 ${106 + i * 3.2} S243 ${103 + i * 5.2} 337 ${12 + i * 6.8}`).join(' ');

export function Compare() {
  const [pair, setPair] = useState<Pair>(() => {
    const params = new URLSearchParams(location.search);
    const named = { left: params.get('left') ?? '', right: params.get('right') ?? '' };
    return readPair(named.left || named.right ? named : readPreferences().compare ?? named);
  });
  const [open, setOpen] = useState<ComparisonMetric | null>(null);
  const [left, right] = pair;
  const names = comparisonNames(pair);

  // The default pair keeps the short URL until someone names a side.
  useLayoutEffect(() => {
    const href = pairHref(pair);
    if (/[?&](left|right)=/.test(location.search) || href !== pairHref(readPair({ left: '', right: '' }))) history.replaceState(null, '', href);
  }, [pair]);

  function update(next: Pair) {
    savePreferences({ compare: { left: modelParam(next[0]), right: modelParam(next[1]) } });
    setPair(next);
  }
  const choose = (side: Side, model: Model) => update(side === 0 ? [model, right] : [left, model]);

  const shownGroups = pair.map((model) => effortGroup(model.effort));
  const selected = [...new Set(pair.map((model) => model.family))];
  const benchmarksHref = `/?selected=${selected.join(',')}&excluded=${defaultExcluded.filter((group) => !shownGroups.includes(group)).join(',')}`;

  return (
    <>
      <a href="#compare" className="skip-link sr-only">Skip to comparison</a>
      <SiteHeader current="compare" />
      <div className="compare-workspace">
        <main id="compare" className="ws-main" tabIndex={-1}>
          <h1 className="sr-only">Compare models</h1>
          <div className="compare-pair">
            <ModelPicker pair={pair} side={0} choose={choose} />
            <button className="compare-swap" aria-label="Swap models" onClick={() => update([right, left])}>
              <Icon size={19}><path d="M3 8h17l-4-4M21 16H4l4 4" /></Icon>
            </button>
            <ModelPicker pair={pair} side={1} choose={choose} />
          </div>
          <p className="compare-summary" aria-live="polite">
            <Verdict pair={pair} names={names} metric="cost" />
            <Verdict pair={pair} names={names} metric="intelligence" />
          </p>
          {comparisonMetrics.map((metric) => {
            const expandable = pair.some((model) => variants(model).filter((row) => row[metric] !== null).length > 1);
            const expanded = expandable && open === metric;
            const scores = <Scores pair={pair} metric={metric} expandable={expandable} />;
            return (
              <section key={metric} className="compare-row" data-expanded={expanded || undefined}>
                {expandable
                  ? <button className="compare-score" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : metric)}>{scores}</button>
                  : <div className="compare-score">{scores}</div>}
                {expanded && <EffortChart pair={pair} names={names} metric={metric} choose={choose} />}
              </section>
            );
          })}
        </main>
        <footer className="ws-foot">
          <span><a href="https://artificialanalysis.ai/">Artificial Analysis</a> · <time dateTime={fetchedAt}>{formatUtcDate(fetchedAt)}</time></span>
          <a href={benchmarksHref}>Open in Benchmarks <Icon size={14} aria-hidden="true"><path d="M5 19 19 5M6 5h13v13" /></Icon></a>
        </footer>
      </div>
    </>
  );
}

/** The shortest names that tell the pair apart: "Astra" and "Fable", or "Medium" and "High" for one model. */
function comparisonNames(pair: Pair) {
  if (pair[0].family === pair[1].family) return pair.map(effortName);
  const full = pair.map(shortName);
  const short = full.map((name) => name.replace(/^GPT-[\d.]+ (?=[A-Za-z])/, '').replace(/^(Opus|Fable|Haiku|Sonnet) [\d.]+$/, '$1'));
  return short[0] === short[1] ? full : short;
}

/** One sentence on who costs less or scores higher. */
function Verdict({ pair, names, metric }: { pair: Pair; names: readonly string[]; metric: 'cost' | 'intelligence' }) {
  const result = advantage(metric, [pair[0][metric], pair[1][metric]]);
  const value = measurement(pair[0][metric], metric);
  switch (result.kind) {
    case 'unknown': return null;
    case 'equal': return <span>{metric === 'cost' ? `Both cost ${value} per task.` : `Both score ${value} on intelligence.`}</span>;
    case 'lead': return (
      <span className={`side-${result.side}`}>
        {names[result.side]}
        {metric === 'cost'
          ? <> costs <b>{result.gap} less</b> per task.</>
          : <> leads by <b>{result.gap} {result.gap === '1.0' ? 'point' : 'points'}</b> on intelligence.</>}
      </span>
    );
  }
}

/** Both values, with the metric and the winner's margin between them. */
function Scores({ pair, metric, expandable }: { pair: Pair; metric: ComparisonMetric; expandable: boolean }) {
  const result = advantage(metric, [pair[0][metric], pair[1][metric]]);
  const winner = result.kind === 'lead' ? result.side : null;
  const stat = (side: Side) => {
    const model = pair[side];
    return (
      <span className={`compare-stat side-${side}${winner === side ? ' best' : ''}`}>
        <span className="sr-only">{model.name} {effortName(model)} </span>
        {model[metric] === null ? <small>Not measured</small> : measurement(model[metric], metric)}
      </span>
    );
  };
  return (
    <>
      {stat(0)}
      <span className="compare-metric">
        <b>
          {expandable && <Icon size={18} aria-hidden="true"><path d="M3 17 9 10 14 14 21 5M3 21h18" /></Icon>}
          {metric === 'intelligence' ? 'Intelligence' : metrics[metric].label}
          {expandable && <ChevronDown size={15} aria-hidden="true" />}
        </b>
        {result.kind === 'equal' && <span>Equal</span>}
        {result.kind === 'lead' && (
          <span className={`side-${result.side}`}>
            <span className="sr-only">{pair[result.side].name} {effortName(pair[result.side])} </span>
            {result.side === 0 && <Icon size={15}><path d="M20 12H4m7-7-7 7 7 7" /></Icon>}
            {result.text}
            {result.side === 1 && <Icon size={15}><path d="M4 12h16m-7-7 7 7-7 7" /></Icon>}
          </span>
        )}
      </span>
      {stat(1)}
    </>
  );
}

function ModelPicker({ pair, side, choose }: { pair: Pair; side: Side; choose: (side: Side, model: Model) => void }) {
  const model = pair[side];
  const other = pair[side === 0 ? 1 : 0];
  const name = side === 0 ? 'Left' : 'Right';
  const dialog = useRef<HTMLDialogElement>(null);
  /** Null while the dialog is closed. */
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const backdrop = useBackdropClose();
  const levels = variants(model);
  // A model with one level can't face itself.
  const results = query === null ? [] : choices.filter((item) =>
    (item.family !== other.family || variants(item).length > 1) && (!query.trim() || searchRank(item, query) !== null));
  const optionId = (item: Model) => `compare-${name}-${item.family}`;

  function search(next: string | null) {
    setQuery(next);
    setActive(0);
  }
  function pick(item: Model | undefined) {
    const next = item && nearestEffort(variants(item).filter((row) => row.id !== other.id), model.effortOrder);
    if (!next) return;
    choose(side, next);
    dialog.current?.close();
  }
  function move(step: number) {
    if (!results.length) return;
    const next = (active + step + results.length) % results.length;
    setActive(next);
    dialog.current?.querySelectorAll('[role=option]')[next]?.scrollIntoView({ block: 'nearest' });
  }

  return (
    <div className={`compare-picker side-${side}`}>
      <svg className="compare-waves" aria-hidden="true" viewBox="0 0 320 148" preserveAspectRatio="none"><path d={contours} /></svg>
      <button className="compare-name" aria-label={`${name} model: ${model.name}`} aria-haspopup="dialog" onClick={() => {
        search('');
        dialog.current?.showModal();
      }}>
        <Logo model={model} size={26} tint />
        <span>{shortName(model)}</span>
        <ChevronDown size={16} />
      </button>
      <label className="compare-effort">
        {effortName(model)}{!['default', 'none'].includes(model.effort) && ' effort'}
        {levels.length > 1 && (
          <>
            <ChevronDown size={14} />
            <select aria-label={`${name} reasoning effort`} value={model.effort} onChange={(event) => choose(side, levels[event.currentTarget.selectedIndex]!)}>
              {levels.map((row) => <option key={row.id} value={row.effort} disabled={row.id === other.id}>{effortName(row)}</option>)}
            </select>
          </>
        )}
      </label>
      <dialog ref={dialog} className="compare-search" aria-label={`Choose ${name.toLowerCase()} model`} onClose={() => search(null)} {...backdrop}>
        <div>
          <div className="compare-query">
            <Search size={18} />
            <input autoFocus type="search" role="combobox" aria-expanded={query !== null} aria-controls={`compare-options-${side}`} aria-autocomplete="list"
              aria-activedescendant={results[active] && optionId(results[active])} placeholder="Search models or labs" aria-label="Search models or labs"
              value={query ?? ''} onChange={(event) => search(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') move(1);
                else if (event.key === 'ArrowUp') move(-1);
                else if (event.key === 'Enter' && !('isComposing' in event && event.isComposing)) pick(results[active]);
                else return;
                event.preventDefault();
              }} />
            <button aria-label="Close" onClick={() => dialog.current?.close()}><X size={18} /></button>
          </div>
          <div id={`compare-options-${side}`} className="compare-options" role="listbox" aria-label={`${name} model choices`}>
            {query && !results.length && <p role="status">No matching models</p>}
            {results.map((item, index) => (
              <button key={item.family} id={optionId(item)} role="option" tabIndex={-1} aria-selected={item.family === model.family}
                data-active={index === active || undefined} onMouseMove={() => setActive(index)} onClick={() => pick(item)}>
                <Logo model={item} size={18} />
                <span>{item.name}</span>
                <small>{item.labName}</small>
              </button>
            ))}
          </div>
        </div>
      </dialog>
    </div>
  );
}
