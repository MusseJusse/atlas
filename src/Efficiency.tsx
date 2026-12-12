import { useCallback, useState } from 'preact/hooks';
import type { CSSProperties } from 'react';
import { memo } from './preact-lite';
import snapshot from 'virtual:benchmarks-efficiency';
import { ChevronDown } from './Icons';
import { SiteHeader } from './SiteHeader';
import { usePage } from './usePage';
import { costMultiplier, efficiencySeries, elapsedTimeSinceFirstRecord, type EfficiencyLine } from './efficiency-data';
import { formatUtcDate } from './formatDate';
import { format, shortName } from './formatModel';
import './efficiency.css';

const source = 'https://artificialanalysis.ai/trends#efficiency';
const lines = efficiencySeries(snapshot.models);

// Every row shares one log cost axis, so a longer arrow is a bigger price drop.
const values = lines.flatMap((line) => line.points.map((point) => point.value));
const low = Math.log10(Math.min(...values) * 0.7);
const high = Math.log10(Math.max(...values) * 1.4);
const position = (value: number) => `${((Math.log10(value) - low) / (high - low)) * 100}%`;
const ticks = [0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 100].filter((tick) => Math.log10(tick) > low && Math.log10(tick) < high);

const multOneDecimal = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
const multWhole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
// Drops under 2× read as a percentage, so a tiny change never rounds to "1× cheaper".
const times = (multiplier: number) => multiplier < 2
  ? `${Math.round((1 - 1 / multiplier) * 100)}%`
  : `${(multiplier < 10 ? multOneDecimal : multWhole).format(multiplier)}×`;

const snapshotYear = snapshot.fetchedAt.slice(0, 4);
const daySameYear = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayWithYear = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const monthSameYear = new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' });
const monthWithYear = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
// Dates outside the snapshot's year keep their year, so records across years stay unambiguous.
const day = (value: string) =>
  (value.slice(0, 4) === snapshotYear ? daySameYear : dayWithYear).format(new Date(`${value}T00:00:00Z`));
const month = (value: string) =>
  (value.slice(0, 4) === snapshotYear ? monthSameYear : monthWithYear).format(new Date(`${value}T00:00:00Z`));
const latest = (line: EfficiencyLine) => line.points.at(-1)!;

// The headline names the score whose price fell the most.
const biggest = lines
  .filter((line) => line.points.length > 1)
  .reduce<EfficiencyLine | null>((best, line) => !best || costMultiplier(line, latest(line)) > costMultiplier(best, latest(best)) ? line : best, null);

// Precompute rung display values and intermediate dot offsets once at module load.
const preparedLines = lines.map((line) => {
  if (!line.points.length) return { line, empty: true as const };
  const first = line.points[0]!;
  const now = latest(line);
  const multiplier = costMultiplier(line, now);
  const elapsed = elapsedTimeSinceFirstRecord(line, now);
  const betweenRaw = line.points.slice(1, -1);
  // Precompute rank by value so overlapping dots step 8px apart without O(K^2) scans during render.
  const sortedValues = betweenRaw.map((point) => point.value).sort((a, b) => a - b);
  const between = betweenRaw.map((point) => {
    let cheaperCount = 0;
    while (cheaperCount < sortedValues.length && sortedValues[cheaperCount]! < point.value) cheaperCount++;
    return {
      id: point.model.id,
      left: `max(${position(point.value)}, calc(${position(now.value)} + ${24 + 8 * cheaperCount}px))`,
    };
  });
  return {
    line,
    empty: false as const,
    first,
    now,
    multiplier,
    elapsed,
    between,
    firstPos: position(first.value),
    nowPos: position(now.value),
    firstCost: format(first.value, 'cost'),
    nowCost: format(now.value, 'cost'),
    timesLabel: times(multiplier),
  };
});

type PreparedLine = (typeof preparedLines)[number];

export function Efficiency() {
  const [open, setOpen] = useState<number | null>(null);
  usePage('Atlas · Efficiency');
  const handleToggle = useCallback((threshold: number) => {
    setOpen((current) => (current === threshold ? null : threshold));
  }, []);

  return (
    // The sheet is as tall as its rows, scrolling only when the window is shorter; the footer follows it.
    <div className="grid h-dvh grid-rows-[var(--header-height)_minmax(0,auto)_1fr] phone:block phone:h-auto">
      <a href="#efficiency-workspace" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-40 focus:rounded-md focus:bg-panel focus:p-3">Skip to efficiency</a>
      <SiteHeader current="efficiency" />
      <main
        id="efficiency-workspace"
        tabIndex={-1}
        className="efficiency-workspace mx-7 mt-6 mb-2 min-h-0 min-w-0 overflow-y-auto rounded-[14px] bg-panel px-7 pt-6 pb-5 [outline:none] [scrollbar-width:thin] short:mt-4 compact:mx-5 mobile:mx-4 mobile:mt-4 mobile:mb-0 phone:overflow-visible phone:mx-0 phone:mt-0 phone:rounded-none phone:px-4 phone:pt-5"
      >
        <h1 className="display m-0 max-w-[30ch] text-[30px] leading-[1.1] text-balance phone:text-[24px]">
          {biggest
            ? `The cheapest model to reach ${biggest.threshold} on the Intelligence index costs ${times(costMultiplier(biggest, latest(biggest)))} less than ${month(biggest.points[0]!.date)}'s first.`
            : 'The cheapest model at each Intelligence index score.'}
        </h1>
        <p className="mt-2 mb-0 max-w-[72ch] text-[13px] leading-5 text-pretty text-fg-2">
          Each arrow runs from the first model to reach a score to the cheapest one today, in API cost per Intelligence index task. All prices are today's. Records in between follow release date. Open a row for every record.
        </p>
        <p className="mt-3 mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-fg-2" aria-hidden="true">
          <span className="inline-flex items-center gap-1.5"><span className="ladder-dot ladder-first" />First record</span>
          <span className="inline-flex items-center gap-1.5"><span className="ladder-dot ladder-between" />Records in between</span>
          <span className="inline-flex items-center gap-1.5"><span className="ladder-dot ladder-now" />Cheapest today</span>
        </p>
        <div className="ladder">
          <div className="ladder-grid" aria-hidden="true">
            <span />
            <div className="ladder-axis">
              {ticks.map((tick) => <span key={tick} style={{ left: position(tick) }}>{format(tick, 'cost', true)}</span>)}
            </div>
          </div>
          {preparedLines.map((item) => (
            <Rung key={item.line.threshold} item={item} open={open === item.line.threshold} onToggle={handleToggle} />
          ))}
        </div>
      </main>
      <footer className="phone:border-t phone:border-line flex flex-wrap items-center justify-between gap-x-5 gap-y-1 self-start px-7 py-3 text-[12px] leading-5 text-fg-3 short:py-2 compact:px-5 mobile:px-4 phone:pt-5 phone:pb-[calc(20px+env(safe-area-inset-bottom))]">
        <span>
          Data from{' '}
          <a href={source} target="_blank" rel="noreferrer" className="underline-offset-4 hover:text-accent hover:underline">Artificial Analysis</a>
        </span>
        <span title={`Snapshot captured ${snapshot.fetchedAt}`}>Snapshot captured <time dateTime={snapshot.fetchedAt}>{formatUtcDate(snapshot.fetchedAt, 'short')}</time></span>
      </footer>
    </div>
  );
}

/** One score's price history: an arrow from its first record to its cheapest model today. */
const Rung = memo(function Rung({
  item,
  open,
  onToggle,
}: {
  item: PreparedLine;
  open: boolean;
  onToggle: (threshold: number) => void;
}) {
  const { line } = item;
  const score = `Score ≥ ${line.threshold}`;
  if (item.empty)
    return (
      <div className="ladder-grid ladder-row">
        <span className="ladder-score">{score}</span>
        <span className="text-[12px] text-fg-2">No model with a measured cost reaches this score yet.</span>
      </div>
    );
  const { first, now, elapsed, between, firstPos, nowPos, firstCost, nowCost, timesLabel } = item;
  const change = line.points.length > 1
    ? <><span><b>{timesLabel}</b> cheaper</span> <span>in {elapsed}</span></>
    : <span>First record</span>;
  const id = `efficiency-records-${line.threshold}`;
  return (
    <div className={`ladder-row${open ? ' ladder-open' : ''}`}>
      <button
        className="ladder-grid ladder-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => onToggle(line.threshold)}
        aria-label={line.points.length > 1
          ? `${score}: ${firstCost} to ${nowCost}, ${timesLabel} cheaper in ${elapsed}`
          : `${score}: ${nowCost}, first record`}
      >
        <span className="ladder-score">{score}</span>
        <span className="ladder-track" aria-hidden="true">
          {line.points.length > 1 && <span className="ladder-arrow" style={{ left: `calc(${nowPos} + 8px)`, right: `calc(100% - ${firstPos})` } as CSSProperties} />}
          {between.map((dot) => <span key={dot.id} className="ladder-dot ladder-between" style={{ left: dot.left }} />)}
          {line.points.length > 1 && <span className="ladder-dot ladder-first" style={{ left: firstPos }} />}
          <span className="ladder-dot ladder-now" style={{ left: nowPos }} />
          <span className="ladder-price ladder-price-now" style={{ left: nowPos }}>{nowCost}</span>
          {line.points.length > 1 && <span className="ladder-price" style={{ left: firstPos }}>{firstCost}</span>}
        </span>
        <span className="ladder-change">
          <span className="ladder-change-text">{change}</span>
          <ChevronDown size={14} aria-hidden="true" className={`ml-1 shrink-0 text-fg-3 ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {/* The list container stays mounted while closed so aria-controls always resolves; items mount on open. */}
      <ol id={id} className="ladder-records" aria-label={`${score} records`} hidden={!open}>
        {open && line.points.map((point) => (
          <li key={point.model.id}>
            <time dateTime={point.date}>{day(point.date)}</time>
            <span><b>{shortName(point.model)}</b> <span className="text-fg-3">{point.model.effortLabel.toLowerCase()}</span></span>
            <span className="ladder-after">
              {point === first ? 'First record' : <><b className="text-fg-2">{times(costMultiplier(line, point))}</b> cheaper after {elapsedTimeSinceFirstRecord(line, point)}</>}
            </span>
            <b className={point === now ? 'text-accent' : undefined}>{format(point.value, 'cost')}</b>
          </li>
        ))}
      </ol>
    </div>
  );
});
