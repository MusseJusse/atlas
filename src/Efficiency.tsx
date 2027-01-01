import { useState } from 'preact/hooks';
import { efficiencySeries, elapsed } from './efficiency-data';
import { formatUtcDate, withoutYear } from './formatDate';
import { format, shortName } from './formatModel';
import { ChevronDown } from './Icons';
import { fetchedAt, models } from './models';
import { logScale } from './scales';
import { SiteHeader } from './SiteHeader';
import './efficiency.css';

/** Every reached score, with its first record and its cheapest model today. */
const rungs = efficiencySeries(models).flatMap(({ threshold, points }) => {
  const [first, now] = [points[0], points.at(-1)];
  return first && now ? [{ threshold, points, first, now, multiplier: first.value / now.value }] : [];
});
type Rung = (typeof rungs)[number];
const biggest = rungs.toSorted((a, b) => b.multiplier - a.multiplier)[0];

// Every row shares one log axis, so a longer arrow is a bigger price drop.
const costs = rungs.flatMap((rung) => rung.points.map((point) => point.value));
const scale = logScale([Math.min(...costs) * 0.5, Math.max(...costs) * 2.4], [0, 100]);
const position = (value: number) => `${scale(value)}%`;
const ticks = [0.001, 0.003, 0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 100, 300].filter((tick) => scale(tick) > 0 && scale(tick) < 100);

/** Drops under 2× read as a percentage, so a tiny change never rounds to "1× cheaper". */
function times(multiplier: number) {
  return multiplier < 2 ? `${Math.round((1 - 1 / multiplier) * 100)}%` : `${+multiplier.toFixed(multiplier < 10 ? 1 : 0)}×`;
}

export function Efficiency() {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="grid min-h-dvh grid-rows-[var(--header-height)_auto_1fr] phone:block phone:min-h-0">
      <a href="#efficiency-workspace" className="sr-only skip-link">Skip to efficiency</a>
      <SiteHeader current="efficiency" />
      <main id="efficiency-workspace" tabIndex={-1} className="page-sheet">
        <div className="px-7 pt-7 pb-4 phone:px-4 phone:pt-5 phone:pb-3">
          <h1 className="display m-0 text-[30px] leading-[1.15] text-pretty phone:text-[24px]">
            {biggest ? (
              <>
                The cheapest model to reach {biggest.threshold} on the Intelligence index is{' '}
                <span className="text-accent">{times(biggest.multiplier)} cheaper</span> than the first one in {withoutYear(formatUtcDate(biggest.first.date, 'long'), fetchedAt).replace(/^\d+ /, '')}.
              </>
            ) : 'The cheapest model at each Intelligence index score.'}
          </h1>
          <p className="mt-2 mb-0 text-[14px] leading-5 text-pretty text-fg-2">API cost to run one Intelligence index task, at today&apos;s prices.</p>
          <div className="ladder-legend mt-4" aria-hidden="true">
            <span className="ladder-legend-diagram">
              <span className="ladder-legend-now">Cheapest today</span>
              <span className="ladder-legend-glyph">
                <span className="ladder-dot ladder-now" />
                <span className="ladder-legend-stem"><ArrowHead /><span className="ladder-legend-tick" /><span className="ladder-legend-tick" /></span>
                <span className="ladder-dot ladder-first" />
              </span>
              <span>First to reach score</span>
            </span>
            <span className="ladder-legend-meta">Ticks mark new records · log scale</span>
          </div>
        </div>
        <div className="ladder-grid ladder-header" aria-hidden="true">
          <span className="ladder-col-label">Index score</span>
          <div className="ladder-axis">{ticks.map((tick) => <span key={tick} style={{ left: position(tick) }}>{format(tick, 'cost', true)}</span>)}</div>
          <span className="ladder-col-label ladder-col-right">Price drop</span>
        </div>
        {rungs.map((rung) => (
          <RungRow key={rung.threshold} {...rung} open={open === rung.threshold} onToggle={() => setOpen(open === rung.threshold ? null : rung.threshold)} />
        ))}
      </main>
      <footer className="page-foot self-start">
        <span>Data from <a href="https://artificialanalysis.ai/trends#efficiency" target="_blank" rel="noreferrer">Artificial Analysis</a></span>
        <span title={`Snapshot captured ${fetchedAt}`}>Snapshot captured <time dateTime={fetchedAt}>{formatUtcDate(fetchedAt)}</time></span>
      </footer>
    </div>
  );
}

function ArrowHead({ left }: { left?: string }) {
  return (
    <svg className="ladder-head" style={{ left }} width="5" height="7" viewBox="0 0 5 7" aria-hidden="true">
      <path d="M4.2 1 1 3.5 4.2 6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** One score's price history: an arrow from its first record to its cheapest model today. */
function RungRow({ threshold, points, first, now, multiplier, open, onToggle }: Rung & { open: boolean; onToggle: () => void }) {
  const dropped = first !== now;
  const [firstX, nowX] = [position(first.value), position(now.value)];
  const [firstCost, nowCost] = [format(first.value, 'cost'), format(now.value, 'cost')];
  const id = `efficiency-records-${threshold}`;
  const took = elapsed(first.date, now.date);
  return (
    <div className={open ? 'ladder-row ladder-open' : 'ladder-row'}>
      <button className="ladder-grid ladder-toggle" aria-expanded={open} aria-controls={id} onClick={onToggle}
        aria-label={`Score ≥ ${threshold}: ${dropped ? `${firstCost} to ${nowCost}, ${times(multiplier)} cheaper in ${took}` : `${nowCost}, first record`}`}>
        <span className="ladder-score"><span className="ladder-score-prefix">Score </span>≥ {threshold}</span>
        <span className="ladder-track" aria-hidden="true">
          <span className="ladder-gridlines">{ticks.map((tick) => <span key={tick} style={{ left: position(tick) }} />)}</span>
          {points.slice(1, -1).map((point) => <span key={point.model.id} className="ladder-tick" style={{ left: position(point.value) }} />)}
          {dropped && (
            <>
              <span className="ladder-arrow" style={{ left: `calc(${nowX} + 5px)`, right: `calc(100% - ${firstX})` }} />
              <ArrowHead left={`calc(${nowX} + 5px)`} />
              <span className="ladder-dot ladder-first" style={{ left: firstX }} />
              <span className="ladder-price ladder-price-first" style={{ '--x': firstX }}>{firstCost}</span>
            </>
          )}
          <span className="ladder-dot ladder-now" style={{ left: nowX }} />
          <span className="ladder-price ladder-price-now" style={{ '--x': nowX }}>{nowCost}</span>
        </span>
        <span className="ladder-change">
          <span className="ladder-change-text">
            {dropped && <span className="ladder-mult"><b className={threshold === biggest?.threshold ? 'ladder-accent' : undefined}>{times(multiplier)}</b> cheaper</span>}
            <span className="ladder-elapsed">{dropped ? `in ${took}` : 'First record'}</span>
          </span>
          <span className="ladder-chevron" aria-hidden="true"><ChevronDown size={14} className={open ? 'rotate-180' : undefined} /></span>
        </span>
      </button>
      {/* Mounted while closed, so aria-controls always resolves. */}
      <div className="ladder-drawer" hidden={!open}>
        <div className="ladder-records-head" aria-hidden="true">
          <span className="ladder-date-cell"><span /><span>Date</span></span>
          <span>Model</span>
          <span className="ladder-nums-cell"><span className="text-right">Drop</span><span className="text-right">Cost</span></span>
        </div>
        <ol id={id} className="ladder-records" aria-label={`Score ≥ ${threshold} records`}>
          {open && points.map((point) => (
            <li key={point.model.id}>
              <span className="ladder-date-cell">
                <span className="ladder-rail" aria-hidden="true"><span className={`ladder-rail-mark ${point === now ? 'ladder-now' : point === first ? 'ladder-first' : 'ladder-rail-mid'}`} /></span>
                <time dateTime={point.date}>{withoutYear(formatUtcDate(point.date), fetchedAt)}</time>
              </span>
              <span className="ladder-model"><b>{shortName(point.model)}</b> <span className="ladder-effort">·&nbsp;{point.model.effortLabel.toLowerCase()}</span></span>
              <span className="ladder-nums-cell">
                <span className={point === now ? 'ladder-drop ladder-accent' : 'ladder-drop'}>{point === first ? '—' : times(first.value / point.value)}</span>
                <b className={point === now ? 'ladder-cost text-accent' : 'ladder-cost'}>{format(point.value, 'cost')}</b>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
