import { reasoningLabel } from '../data/efforts';
import type { Model } from '../data/schema';
import { subscriptionSource, type TaskPricing } from '../data/subscriptions';
import { formatUtcDate } from '../formatDate';
import { format, formatModelValue, metricLabel, shortName, type Metric } from '../formatModel';
import { Icon, X } from '../Icons';
import { Logo } from '../Logo';
import { modelColor, textColor } from '../model-presentation';
import { compareHref, pageLink } from '../pages';
import { modelInsight } from './insight';

const smallLink = 'inline-flex min-h-8 items-center py-1 text-[12px] underline underline-offset-4 mobile:min-h-10';

/** The selected configuration, for the desktop card, the phone sheet, and phone rankings. */
export function ConfigurationDetails({ model, metric, rows, pinned, onClose }: {
  model: Model;
  metric: Metric;
  /** The visible rows, which the insight compares against. */
  rows: readonly Model[];
  /** A preview vanishes when its point blurs, so its links stay out of the tab order until it's pinned. */
  pinned: boolean;
  onClose: () => void;
}) {
  const insight = modelInsight(model, rows, metric);
  const pricing = model.taskPricing;
  const estimated = pricing?.basis === 'subscription';
  const measurements = [...new Set<Metric>(['intelligence', metric, 'cost', 'tokensTotal'])].slice(0, estimated ? 2 : 3)
    .map((metric) => [metricLabel(model, metric), metric === 'intelligence' ? model.intelligence?.toFixed(2) ?? 'Not measured' : formatModelValue(model, metric)]);
  if (estimated) measurements.push(['Measured API cost per task', format(pricing.apiCost, 'cost')]);
  const tabIndex = pinned ? undefined : -1;
  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <strong className="flex min-w-0 items-center gap-2 text-[14px] font-[600] tracking-[-0.1px]" style={{ color: textColor(model) }}>
          <Logo model={model} size={19} />
          {shortName(model)}
        </strong>
        {pinned && (
          <button className="-my-3 -mr-3 flex size-11 shrink-0 items-center justify-center rounded-md text-fg-2 hover:bg-hover hover:text-accent"
            onClick={onClose} aria-label="Clear selected configuration">
            <X size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-3 text-[12px] text-fg-2">
        <span>{reasoningLabel(model)}</span>
        {!pinned && <span className="text-fg-3">Select to pin</span>}
      </div>
      {insight && (
        <p className="mt-2.5 mb-0 border-l-2 pl-2.5 text-[12.5px] leading-[1.42] font-[500] text-fg text-pretty" data-insight
          style={{ borderColor: `color-mix(in srgb, ${modelColor(model)} 55%, var(--line-2))` }}>
          {insight}
        </p>
      )}
      <dl className="mt-3 mb-3 divide-y divide-line border-y border-line text-[12px]">
        {measurements.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 py-2">
            <dt className="text-fg-2">{label}</dt>
            <dd className="m-0 whitespace-nowrap font-[600] tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {pricing && <PricingSource pricing={pricing} tabIndex={tabIndex} />}
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {model.intelligence !== null && (
          <a className={`${smallLink} gap-1 font-[550] text-accent hover:text-fg`} {...pageLink(compareHref(model))} aria-label={`Compare ${model.name}`} tabIndex={tabIndex}>
            Compare
            <Icon size={12} strokeWidth={2.2} aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></Icon>
          </a>
        )}
        <a className={`${smallLink} text-fg-2 hover:text-accent`} href={`https://artificialanalysis.ai/models/${model.family}`} target="_blank" rel="noreferrer"
          aria-label={`View ${model.name} on Artificial Analysis`} tabIndex={tabIndex}>
          Artificial Analysis
        </a>
      </div>
    </div>
  );
}

/** Allowance data covers one day or a "start~end" range. */
const allowanceDates = (dates: string) => dates.replace(/\d{4}-\d{2}-\d{2}/g, (day) => formatUtcDate(day)).replace('~', ' to ');

/** Where a subscription estimate comes from, or why there isn't one. */
function PricingSource({ pricing, tabIndex }: { pricing: TaskPricing; tabIndex: number | undefined }) {
  switch (pricing.basis) {
    case 'api-fallback': return <p className="mt-2 mb-0 text-[11px] leading-5 text-fg-2">API fallback. {pricing.reason}</p>;
    case 'subscription': return (
      <div className="mt-2 text-[11px] leading-5 text-fg-2 [&_p]:m-0">
        <p>Assumes one model uses the full allowance. Estimated cost, not measured spend.</p>
        <p>{pricing.plan}, ${pricing.feeUsd}/mo. Estimate confidence: {pricing.confidence}.</p>
        <p>Allowance data: {allowanceDates(pricing.dataDate)}. {pricing.resetBoost > 1 ? `Bonus resets boost allowance ×${pricing.resetBoost.toFixed(2)}.` : 'No bonus reset boost.'}</p>
        <p>
          {pricing.reading ? `API-cost ratio from MyPriors: ${pricing.reading}.` : 'External coding token mix across reasoning levels. Model allowances are not additive.'}
          {pricing.sameAs && ` Allowance based on ${pricing.sameAs}.`}
        </p>
        <a href="https://mypriors.com/benchmarks/subscription-token-price" target="_blank" rel="noreferrer" tabIndex={tabIndex} className="inline-block py-1 underline underline-offset-4 hover:text-accent">
          MyPriors prices, {formatUtcDate(subscriptionSource.capturedAt)}
        </a>
      </div>
    );
  }
}
