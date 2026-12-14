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
const candidateTicks = [0.001, 0.003, 0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 100, 300] as const;
const values = lines.flatMap((line) => line.points.map((point) => point.value));
const minValue = values.length ? Math.min(...values) : 0.1;
const maxValue = values.length ? Math.max(...values) : 10;
// Include the nearest tick at or below the cheapest record and leave room for inline end labels.
const lowerTick = candidateTicks.findLast((tick) => tick <= minValue) ?? minValue;
const low = Math.log10(Math.min(minValue * 0.52, lowerTick * 0.65));
const high = Math.log10(maxValue * 2.4);
const position = (value: number) => `${((Math.log10(value) - low) / (high - low)) * 100}%`;
const ticks = candidateTicks.filter((tick) => Math.log10(tick) > low && Math.log10(tick) < high);
const tickPositions = ticks.map((tick) => ({ tick, label: format(tick, 'cost', true), left: position(tick) }));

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

// Precompute rung display values once at module load.
const preparedLines = lines.map((line) => {
  if (!line.points.length) return { line, empty: true as const };
  const first = line.points[0]!;
  const now = latest(line);
  const multiplier = costMultiplier(line, now);
  const elapsed = elapsedTimeSinceFirstRecord(line, now);
  const between = line.points.slice(1, -1).map((point) => ({
    id: point.model.id,
    left: position(point.value),
  }));
  return {
    line,
    empty: false as const,
    isBiggest: biggest?.threshold === line.threshold,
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

function ArrowHead({ style }: { style?: CSSProperties }) {
  return (
    <svg className="ladder-head" style={style} width="5" height="7" viewBox="0 0 5 7" aria-hidden="true">
      <path d="M4.2 1 1 3.5 4.2 6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Efficiency() {
  const [open, setOpen] = useState<number | null>(null);
  usePage('Atlas · Efficiency');
  const handleToggle = useCallback((threshold: number) => {
    setOpen((current) => (current === threshold ? null : threshold));
  }, []);

  return (
    // The sheet grows with expanded rows so the page scrolls naturally and the footer follows it.
    <div className="grid min-h-dvh grid-rows-[var(--header-height)_auto_1fr] phone:block phone:min-h-0">
      <a href="#efficiency-workspace" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-40 focus:rounded-md focus:bg-panel focus:p-3">Skip to efficiency</a>
      <SiteHeader current="efficiency" />
      <main
        id="efficiency-workspace"
        tabIndex={-1}
        className="efficiency-workspace mx-7 mt-6 mb-2 min-w-0 max-w-[1080px] rounded-[14px] bg-panel [outline:none] min-[1136px]:mx-auto min-[1136px]:w-full short:mt-4 compact:mx-5 mobile:mx-4 mobile:mt-4 mobile:mb-0 phone:mx-0 phone:mt-0 phone:rounded-none"
      >
        <div className="px-7 pt-7 pb-4 phone:px-4 phone:pt-5 phone:pb-3">
          <h1 className="display m-0 text-[30px] leading-[1.15] text-pretty phone:text-[24px]">
            {biggest ? (
              <>
                The cheapest model to reach {biggest.threshold} on the Intelligence index is{' '}
                <span className="text-accent">{times(costMultiplier(biggest, latest(biggest)))} cheaper</span>{' '}
                than the first one in {month(biggest.points[0]!.date)}.
              </>
            ) : (
              'The cheapest model at each Intelligence index score.'
            )}
          </h1>
          <p className="mt-2 mb-0 text-[14px] leading-5 text-pretty text-fg-2">
            API cost to run one Intelligence index task, at today&apos;s prices.
          </p>
          <div className="ladder-legend mt-4" aria-hidden="true">
            <span className="ladder-legend-diagram">
              <span className="ladder-legend-now">Cheapest today</span>
              <span className="ladder-legend-glyph">
                <span className="ladder-dot ladder-now" />
                <span className="ladder-legend-stem">
                  <ArrowHead />
                  <span className="ladder-legend-tick" />
                  <span className="ladder-legend-tick" />
                </span>
                <span className="ladder-dot ladder-first" />
              </span>
              <span>First to reach score</span>
            </span>
            <span className="ladder-legend-meta">Ticks mark new records · log scale</span>
          </div>
        </div>
        <div className="ladder">
          <div className="ladder-grid ladder-header" aria-hidden="true">
            <span className="ladder-col-label">Index score</span>
            <div className="ladder-axis">
              {tickPositions.map(({ tick, label, left }) => (
                <span key={tick} style={{ left }}>{label}</span>
              ))}
            </div>
            <span className="ladder-col-label ladder-col-right">Price drop</span>
          </div>
          {preparedLines.map((item) => (
            <Rung key={item.line.threshold} item={item} open={open === item.line.threshold} onToggle={handleToggle} />
          ))}
        </div>
      </main>
      <footer className="phone:border-t phone:border-line mx-7 flex max-w-[1080px] flex-wrap items-center justify-between gap-x-5 gap-y-1 self-start px-0 py-3 text-[12px] leading-5 text-fg-3 min-[1136px]:mx-auto min-[1136px]:w-full short:py-2 compact:mx-5 mobile:mx-4 phone:mx-0 phone:px-4 phone:pt-5 phone:pb-[calc(20px+env(safe-area-inset-bottom))]">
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
      <div className="ladder-grid ladder-row ladder-empty">
        <span className="ladder-score"><span className="ladder-score-prefix">Score </span>≥ {line.threshold}</span>
        <span className="text-[12px] text-fg-2">No model with a measured cost reaches this score yet.</span>
      </div>
    );
  const { first, now, isBiggest, elapsed, between, firstPos, nowPos, firstCost, nowCost, timesLabel } = item;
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
        <span className="ladder-score"><span className="ladder-score-prefix">Score </span>≥ {line.threshold}</span>
        <span className="ladder-track" aria-hidden="true">
          <span className="ladder-gridlines">
            {tickPositions.map(({ tick, left }) => <span key={tick} style={{ left }} />)}
          </span>
          {line.points.length > 1 && (
            <>
              <span className="ladder-arrow" style={{ left: `calc(${nowPos} + 5px)`, right: `calc(100% - ${firstPos})` }} />
              <ArrowHead style={{ left: `calc(${nowPos} + 5px)` }} />
            </>
          )}
          {between.map((tick) => <span key={tick.id} className="ladder-tick" style={{ left: tick.left }} />)}
          {line.points.length > 1 && <span className="ladder-dot ladder-first" style={{ left: firstPos }} />}
          <span className="ladder-dot ladder-now" style={{ left: nowPos }} />
          <span className="ladder-price ladder-price-now" style={{ '--x': nowPos } as CSSProperties}>{nowCost}</span>
          {line.points.length > 1 && <span className="ladder-price ladder-price-first" style={{ '--x': firstPos } as CSSProperties}>{firstCost}</span>}
        </span>
        <span className="ladder-change">
          <span className="ladder-change-text">
            {line.points.length > 1 ? (
              <>
                <span className="ladder-mult"><b className={isBiggest ? 'ladder-accent' : undefined}>{timesLabel}</b> cheaper</span>
                <span className="ladder-elapsed">in {elapsed}</span>
              </>
            ) : (
              <span className="ladder-elapsed">First record</span>
            )}
          </span>
          <span className="ladder-chevron" aria-hidden="true">
            <ChevronDown size={14} className={open ? 'rotate-180' : undefined} />
          </span>
        </span>
      </button>
      {/* The list container stays mounted while closed so aria-controls always resolves; items mount on open. */}
      <div className="ladder-drawer" hidden={!open}>
        <div className="ladder-records-head" aria-hidden="true">
          <span className="ladder-date-cell"><span className="ladder-rail-spacer" /><span>Date</span></span>
          <span>Model</span>
          <span className="ladder-nums-cell">
            <span className="text-right">Drop</span>
            <span className="text-right">Cost</span>
          </span>
        </div>
        <ol id={id} className="ladder-records" aria-label={`${score} records`} hidden={!open}>
          {open && line.points.map((point) => {
            const isFirst = point === first;
            const isNow = point === now;
            return (
              <li key={point.model.id} className={isNow ? 'ladder-record-now' : undefined}>
                <span className="ladder-date-cell">
                  <span className="ladder-rail" aria-hidden="true">
                    <span className={`ladder-rail-mark ${isNow ? 'ladder-now' : isFirst ? 'ladder-first' : 'ladder-rail-mid'}`} />
                  </span>
                  <time dateTime={point.date}>{day(point.date)}</time>
                </span>
                <span className="ladder-model">
                  <b>{shortName(point.model)}</b>{' '}
                  <span className="ladder-effort">·&nbsp;{point.model.effortLabel.toLowerCase()}</span>
                </span>
                <span className="ladder-nums-cell">
                  <span className={`ladder-drop${isNow ? ' ladder-accent' : ''}`}>
                    {isFirst ? '—' : times(costMultiplier(line, point))}
                  </span>
                  <b className={`ladder-cost${isNow ? ' text-accent' : ''}`}>{format(point.value, 'cost')}</b>
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
});
