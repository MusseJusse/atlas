import { useState } from 'preact/hooks';
import type { CSSProperties } from 'react';
import { bobBench, tierLabels, type BbcArm, type BbwArm, type Tier } from './data/bob-bench';
import { bbcGeometry, bbwGeometry, focusTiers, type Focus } from './open-models-geometry';
import { formatUtcDate } from './formatDate';
import { segment, segments } from './segments';
import { SiteHeader } from './SiteHeader';
import { useChartSize } from './useChartSize';
import { usePage } from './usePage';
import './open-models.css';

const { bbw, bbc } = bobBench;
const focuses = ['all', '24gb', '16gb'] as const satisfies readonly Focus[];
const tierColor = (tier: Tier) => `var(--tier-${tier})`;

// Effort runs warm to cool so neighbouring settings stay distinguishable; Glimmer 1.0 recedes.
const bbcColors: Record<string, string> = {
  'glimmer-1-5-xhigh': '#e5533f',
  'glimmer-1-5-high': '#ee8a24',
  'glimmer-1-5-medium': '#c99d0c',
  'glimmer-1-5-low': '#5fa52f',
  'glimmer-1-5-strength-0': '#ad66d8',
  'qwen-4-high': 'var(--accent)',
  'glimmer-1-0': 'var(--fg-3)',
};
const bbcColor = (arm: BbcArm) => bbcColors[arm.id] ?? 'var(--fg-2)';

const leader = bbw.arms.filter((arm) => arm.tier === '24gb').reduce((best, arm) => (arm.score > best.score ? arm : best));

export function OpenModels() {
  usePage('Atlas · Open models');
  const [focus, setFocus] = useState<Focus>('24gb');

  return (
    <div className="grid min-h-dvh grid-rows-[var(--header-height)_auto_1fr] phone:block phone:min-h-0">
      <a href="#open-models-workspace" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-40 focus:rounded-md focus:bg-panel focus:p-3">Skip to open models</a>
      <SiteHeader current="open-models" />
      <main
        id="open-models-workspace"
        tabIndex={-1}
        className="open-models-workspace mx-7 mt-6 mb-2 min-w-0 max-w-[1080px] rounded-[14px] bg-panel [outline:none] min-[1136px]:mx-auto min-[1136px]:w-full short:mt-4 compact:mx-5 mobile:mx-4 mobile:mt-4 mobile:mb-0 phone:mx-0 phone:mt-0 phone:rounded-none"
      >
        <div className="px-7 pt-7 pb-2 phone:px-4 phone:pt-5">
          <h1 className="display m-0 text-[30px] leading-[1.15] text-pretty phone:text-[24px]">
            <span className="text-accent">{leader.model}</span> leads Bob&apos;s 24 GB board at {leader.score.toFixed(3)} in {leader.hours} hours.
          </h1>
          <p className="mt-2 mb-0 text-[14px] leading-5 text-pretty text-fg-2">
            Unbiased Bob runs open models on one consumer GPU and times them on his own suites.
          </p>
        </div>

        <section aria-labelledby="bbw-title" className="px-7 pt-5 pb-6 phone:px-4">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
              <h2 id="bbw-title" className="m-0 text-[17px] font-[650]">Score against wall-clock hours</h2>
              <p className="mt-1 mb-0 text-[13px] text-fg-2">BBW, {bbw.tasks} tasks on an {bbw.hardware}. Each VRAM tier has its own frontier.</p>
            </div>
            <div className={`${segments} w-[240px] phone:w-full`} role="group" aria-label="VRAM tier">
              {focuses.map((option) => (
                <button key={option} type="button" className={segment} aria-pressed={focus === option} onClick={() => setFocus(option)}>
                  {option === 'all' ? 'All' : tierLabels[option]}
                </button>
              ))}
            </div>
          </div>
          <BbwChart focus={focus} />
          <p className="om-note">
            Only {leader.model}&apos;s score and time are exact. Bob printed them; the rest are read off his chart.
            {' '}Mistral 5 Nano ran in the cloud, so it has no VRAM tier and appears beside the 24 GB arms. Bob marks it provisional.
          </p>
        </section>

        <section aria-labelledby="bbc-title" className="border-t border-line px-7 pt-5 pb-6 phone:px-4">
          <h2 id="bbc-title" className="m-0 text-[17px] font-[650]">Tasks solved in a {bbc.budgetMinutes}-minute run</h2>
          <p className="mt-1 mb-0 text-[13px] text-fg-2">
            BBC, {bbc.tasks} tasks, one agent. Small dots are runs, the large dot is the mean, and the dotted line is budget the agent left unused.
          </p>
          <BbcChart />
          <p className="om-note">
            Glimmer 1.5 ran on a 3090 Ti at 262K context and Glimmer 1.0 on a 4090 at 131K, so the two are not hardware-matched.
            {' '}Qwen 4 high is read off Bob&apos;s chart.
          </p>
        </section>
      </main>
      <footer className="phone:border-t phone:border-line mx-7 flex max-w-[1080px] flex-wrap items-center justify-between gap-x-5 gap-y-1 self-start px-0 py-3 text-[12px] leading-5 text-fg-3 min-[1136px]:mx-auto min-[1136px]:w-full short:py-2 compact:mx-5 mobile:mx-4 phone:mx-0 phone:px-4 phone:pt-5 phone:pb-[calc(20px+env(safe-area-inset-bottom))]">
        <span>Data from Unbiased Bob&apos;s {bobBench.episode} stream</span>
        <span>Captured <time dateTime={bobBench.capturedAt}>{formatUtcDate(`${bobBench.capturedAt}T00:00:00Z`, 'short')}</time></span>
      </footer>
    </div>
  );
}

function Mark({ arm, x, y, r, fill, stroke }: { arm: BbwArm; x: number; y: number; r: number; fill: string; stroke: string }) {
  return arm.tier === 'cloud'
    ? <rect x={x - r} y={y - r} width={r * 2} height={r * 2} rx={1.5} fill={fill} stroke={stroke} strokeWidth={2} />
    : <circle cx={x} cy={y} r={r} fill={fill} stroke={stroke} strokeWidth={2} />;
}

function BbwChart({ focus }: { focus: Focus }) {
  const { ref, width, height } = useChartSize();
  const g = bbwGeometry(bbw.arms, focus, width, height);
  const { plot } = g;
  return (
    <>
      <div ref={ref} className="om-stage">
        <svg width={width} height={height} role="img" aria-label={`BBW score against wall-clock hours, ${focus === 'all' ? 'all tiers' : `${tierLabels[focus]} tier`}`}>
        <g aria-hidden="true" fontSize="12" fill="var(--fg-3)">
          {g.yTicks.map((tick) => (
            <g key={tick.value}>
              <line x1={plot.left} x2={plot.right} y1={tick.y} y2={tick.y} stroke="var(--grid)" strokeWidth="0.85" />
              <text x={plot.left - 8} y={tick.y + 4} textAnchor="end">{tick.label}</text>
            </g>
          ))}
          {g.xTicks.map((tick) => (
            <g key={tick.value}>
              <line x1={tick.x} x2={tick.x} y1={plot.top} y2={plot.bottom} stroke="var(--grid)" strokeWidth="0.75" />
              <text x={tick.x} y={plot.bottom + 20} textAnchor="middle">{tick.label}</text>
            </g>
          ))}
          <line x1={plot.left} x2={plot.right} y1={plot.bottom} y2={plot.bottom} stroke="var(--line-2)" />
        </g>
        {g.lines.map((line) => (
          <path key={line.tier} d={line.d} fill="none" stroke={line.active ? tierColor(line.tier) : 'var(--line-2)'} strokeWidth="1.5" opacity={line.active ? 0.6 : 0.5} />
        ))}
        {g.points.map(({ arm, x, y, active, frontier }) => {
          const color = active ? tierColor(arm.tier) : 'var(--line-2)';
          return (
            <g key={arm.id}>
              <title>{`${arm.model} ${arm.setting}, ${tierLabels[arm.tier]}: ${arm.exact ? '' : '≈'}${arm.score} in ${arm.hours} h`}</title>
              <Mark arm={arm} x={x} y={y} r={active ? 4.5 : 3.5} fill={active && frontier ? color : 'var(--panel)'} stroke={color} />
            </g>
          );
        })}
        <g className="om-label" aria-hidden="true">
          {g.points.map(({ arm, label }) => label && (
            <text key={arm.id} x={label.x} y={label.y} textAnchor={label.anchor} fontWeight={arm.exact ? 650 : undefined}>
              {arm.model} <tspan fill="var(--fg-2)">{arm.setting}</tspan>
            </text>
          ))}
        </g>
        </svg>
      </div>
      <div className="om-key" aria-hidden="true">
        {focusTiers[focus].map((tier) => (
          <span key={tier} className={tier === 'cloud' ? 'om-key-square' : undefined} style={{ '--c': tierColor(tier) } as CSSProperties}>{tierLabels[tier]}</span>
        ))}
        <span className="om-key-open">Off frontier</span>
      </div>
    </>
  );
}

function BbcChart() {
  const { ref, width, height } = useChartSize();
  const g = bbcGeometry(bbc.arms, bbc.tasks, bbc.budgetMinutes, width, height);
  const { plot } = g;
  return (
    <>
      <div ref={ref} className="om-stage om-stage-bbc">
        <svg width={width} height={height} role="img" aria-label={`BBC tasks solved out of ${bbc.tasks} against minutes into a ${bbc.budgetMinutes}-minute run`}>
          <g aria-hidden="true" fontSize="12" fill="var(--fg-3)">
            {g.yTicks.map((tick) => (
              <g key={tick.value}>
                <line x1={plot.left} x2={plot.right} y1={tick.y} y2={tick.y} stroke="var(--grid)" strokeWidth="0.85" />
                <text x={plot.left - 8} y={tick.y + 4} textAnchor="end">{tick.label}</text>
              </g>
            ))}
            {g.xTicks.map((tick) => (
              <g key={tick.value}>
                <line x1={tick.x} x2={tick.x} y1={plot.top} y2={plot.bottom} stroke="var(--grid)" strokeWidth="0.75" />
                <text x={tick.x} y={plot.bottom + 20} textAnchor="middle">{tick.label}</text>
              </g>
            ))}
            <line x1={plot.left} x2={plot.right} y1={plot.bottom} y2={plot.bottom} stroke="var(--line-2)" />
          </g>
          {g.arms.map(({ arm, solved, stoppedAt, x, y, runs, labelY }) => {
            const color = bbcColor(arm);
            return (
              <g key={arm.id}>
                <title>{`${arm.model} ${arm.setting}: ${solved.toFixed(1)} of ${bbc.tasks} on average, stopped at ${Math.round(stoppedAt)} minutes over ${arm.runs.length} ${arm.runs.length === 1 ? 'run' : 'runs'}`}</title>
                <line x1={x} x2={plot.right} y1={y} y2={y} stroke={color} strokeWidth="1.6" strokeDasharray="2 4" strokeLinecap="round" />
                {runs.map((run, index) => (
                  <circle key={index} cx={run.x} cy={run.y} r={2.75} fill="var(--panel)" stroke={color} strokeWidth="1.5" />
                ))}
                <circle cx={x} cy={y} r={5} fill={color} stroke="var(--panel)" strokeWidth="1.5" />
                {g.endLabels && (
                  <text className="om-label" x={plot.right + 10} y={labelY + 4} aria-hidden="true">
                    <tspan fontWeight={650}>{formatSolved(solved)}</tspan> {arm.model} <tspan fill="var(--fg-2)">{arm.setting}</tspan>
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      {!g.endLabels && (
        <ul className="om-legend" aria-hidden="true">
          {g.arms.toSorted((a, b) => b.solved - a.solved).map(({ arm, solved }) => (
            <li key={arm.id} style={{ '--c': bbcColor(arm) } as CSSProperties}>
              <b>{formatSolved(solved)}</b> {arm.model} <span>{arm.setting}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const formatSolved = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));
