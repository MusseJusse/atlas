import { useMemo } from 'preact/hooks';
import { PricingDetails } from './PricingDetails';
import { modelInsight } from './model-insight';
import { taskCostLabel } from '../pricing-store';
import { Icon } from '../Icons';
import { X } from '../IconsExtra';
import { Logo } from '../Logo';
import type { Model } from '../models';
import { modelColor } from '../model-presentation';
import { format, formatModelValue, metrics, shortName, type Metric } from '../formatModel';
import { compareHref, preloadSection } from '../routes';

/** The same compact selection overlay on desktop and mobile. */
export function ConfigurationDetails({
  model,
  metric,
  rows,
  mode = 'scatter',
  subscription = false,
  pinned,
  onClose,
}: {
  model: Model;
  metric: Metric;
  rows?: readonly Model[];
  mode?: 'scatter' | 'bars';
  subscription?: boolean;
  pinned: boolean;
  onClose: () => void;
}) {
  const insight = useMemo(
    () => (rows ? modelInsight(model, rows, { metric, mode, subscription }) : null),
    [model, rows, metric, mode, subscription],
  );
  // Keep the active chart metric and two supporting values without duplicate rows.
  const displayMetrics = [...new Set<Metric>(['intelligence', metric, 'cost', 'tokensTotal'])].slice(0, model.taskPricing?.basis === 'subscription' ? 2 : 3);
  const measurements = displayMetrics.map((measurement) => [
    measurement === 'cost' ? taskCostLabel(model) : metrics[measurement].label,
    measurement === 'intelligence' && model.intelligence != null
      ? model.intelligence.toFixed(2)
      : formatModelValue(model, measurement),
  ]);
  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <strong className="flex min-w-0 items-center gap-2 text-[14px] font-[600] tracking-[-0.1px]" style={{ color: `color-mix(in srgb, ${modelColor(model)} 80%, var(--fg))` }}>
          <Logo model={model} size={19} />
          {shortName(model)}
        </strong>
        {pinned && (
          <button
            className="-my-3 -mr-3 flex size-11 shrink-0 items-center justify-center rounded-md text-fg-2 hover:bg-hover hover:text-accent"
            onClick={onClose}
            aria-label="Clear selected configuration"
          >
            <X size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-3 text-[12px] text-fg-2">
        <span>{model.effort === 'none' ? 'No reasoning' : `Reasoning: ${model.effortLabel.toLowerCase()}`}</span>
        {!pinned && <span className="text-fg-3">Select to pin</span>}
      </div>
      {insight && (
        <p
          className="mt-2.5 mb-0 border-l-2 pl-2.5 text-[12.5px] leading-[1.42] font-[500] text-fg text-pretty"
          style={{ borderColor: `color-mix(in srgb, ${modelColor(model)} 55%, var(--line-2))` }}
          data-insight
        >
          {insight}
        </p>
      )}
      {model.taskPricing?.basis === 'subscription' && (
        <p className="mt-2 mb-0 text-[11px] leading-4 text-fg-2">Assumes one model uses the full allowance. Estimated cost, not measured spend.</p>
      )}
      <dl className="mt-3 mb-3 divide-y divide-line border-y border-line text-[12px]">
        {measurements.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 py-2">
            <dt className="text-fg-2">{label}</dt>
            <dd className="m-0 whitespace-nowrap font-[600] tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {model.taskPricing?.basis === 'subscription' && (
        <div className="flex items-baseline justify-between gap-3 text-[12px]">
          <span className="text-fg-2">Measured API cost per task</span><span className="font-[600] tabular-nums">{format(model.taskPricing.apiCost, 'cost')}</span>
        </div>
      )}
      <PricingDetails model={model} pinned={pinned} />
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {(() => {
          const href = compareHref(model);
          return href ? (
            <a
              className="inline-flex min-h-8 items-center gap-1 py-1 text-[12px] font-[550] text-accent underline underline-offset-4 hover:text-fg mobile:min-h-10"
              href={href}
              aria-label={`Compare ${model.name}`}
              tabIndex={pinned ? undefined : -1}
              onPointerEnter={() => preloadSection(href)}
              onFocus={() => preloadSection(href)}
              onTouchStart={() => preloadSection(href)}
            >
              Compare
              <Icon size={12} strokeWidth={2.2} aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></Icon>
            </a>
          ) : null;
        })()}
        <a
          className="inline-flex min-h-8 items-center py-1 text-[12px] text-fg-2 underline underline-offset-4 hover:text-accent mobile:min-h-10"
          href={`https://artificialanalysis.ai/models/${model.family}`}
          target="_blank"
          rel="noreferrer"
          aria-label={`View ${model.name} on Artificial Analysis`}
          // A hover or focus preview vanishes when its point blurs, so its links join the tab order only once pinned.
          tabIndex={pinned ? undefined : -1}
        >
          Artificial Analysis
        </a>
      </div>
    </div>
  );
}
