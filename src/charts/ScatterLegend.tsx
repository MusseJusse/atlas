import type { Metric } from '../chart-definitions';
import type { Model } from '../data/schema';
import { Logo } from '../Logo';
import { markerShape, modelColor, shortName } from '../model-presentation';
import type { Interactions } from './interactions';
import './chart-extras.css';

export function ScatterLegend({
  rows,
  metric,
  interactions,
}: {
  rows: (Model & { score?: number })[];
  metric: Metric;
  interactions: Interactions;
}) {
  const source = rows.toSorted((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const entries = new Map<string, Model>();
  for (const row of source) {
    const key = row.codingAgent ? row.id : row.family;
    if (!entries.has(key)) entries.set(key, row);
  }
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 pt-2.5">
      {[...entries.values()].map((model) => (
        <button
          className="-mx-1.5 flex min-h-8 min-w-0 items-center gap-[7px] phone:min-h-11 rounded-md px-1.5 text-left text-[13px] leading-tight font-[550] text-fg aria-pressed:bg-accent-soft aria-pressed:text-accent"
          key={model.codingAgent ? model.id : model.family}
          aria-label={model.codingAgent?.configuration}
          aria-pressed={interactions.pinned?.id === model.id}
          onClick={() => interactions.togglePin(model)}
        >
          <Logo model={model} />
          <span aria-hidden="true" className="model-key" data-shape={markerShape(model)} style={{ background: modelColor(model) }} />
          {model.codingAgent ? (
            <span className="min-w-0">
              <span className="block truncate">{shortName(model)}</span>
              <span className="block truncate text-[10px] font-normal text-fg-2">
                {model.codingAgent.name}, {model.effortLabel}
              </span>
            </span>
          ) : <span className="min-w-0">{shortName(model)}{metric === 'cost' && model.taskPricing?.basis === 'api-fallback' && <span className="text-[11px] font-normal text-fg-2"> (API)</span>}</span>}
        </button>
      ))}
    </div>
  );
}
