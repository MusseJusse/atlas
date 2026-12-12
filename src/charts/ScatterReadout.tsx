import { ChevronDown, Info, X } from 'lucide-react';
import { useMemo, useRef } from 'react';
import type { Metric } from '../chart-definitions';
import { formatModelValue } from '../formatModel';
import { Logo } from '../Logo';
import { modelColor, reasoningLevel, shortName } from '../model-presentation';
import type { Model } from '../models';
import { ConfigurationDetails } from './ConfigurationDetails';
import type { ScatterGeometry } from './geometry';

/** Also offers a touch and keyboard alternative to picking a point in a dense cluster. */
export function ScatterReadout({ model, series, metric, idle, pinned, onChoose, onClose }: {
  model: Model;
  series: ScatterGeometry['series'];
  metric: Metric;
  idle: boolean;
  pinned: boolean;
  onChoose: (id: string, trigger: HTMLSelectElement) => void;
  onClose: () => void;
}) {
  const details = useRef<HTMLDialogElement>(null);
  // A hover changes the readout on every point, but never changes the options.
  const options = useMemo(() => series.map(({ id, rows }) => (
    <optgroup key={id} label={rows[0]!.name}>
      {rows.map((row) => <option key={row.id} value={row.id}>{row.name}, {reasoningLevel(row)}</option>)}
    </optgroup>
  )), [series]);
  const price = model.taskPricing?.basis === 'subscription' ? 'Est. cost' : model.taskPricing ? 'API fallback' : 'Cost per task';
  const value = (key: Metric) => model[key] == null
    ? <span className="text-[13px] font-medium tracking-normal text-fg-2" title="Not measured">N/A</span>
    : formatModelValue(model, key);
  const level = reasoningLevel(model);
  const effort = model.effort === 'none' ? level : `${level} reasoning`;
  return (
    <>
      <label className="relative flex min-h-11 min-w-0 items-center gap-2.5 rounded-md -ml-2 pl-2 phone:gap-2 hover:bg-hover focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
        <Logo model={model} size={24} />
        <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: modelColor(model) }} />
        <span className="min-w-0">
          <span className="flex items-baseline gap-1.5">
            <strong className="truncate text-[16px] font-semibold tracking-tight text-fg mobile:text-[14px]">{shortName(model)}</strong>
            {idle && <span className="shrink-0">· Top score</span>}
          </span>
          <span className="flex items-center gap-1 text-fg-2">
            <span className="truncate">{effort}</span>
            <ChevronDown size={14} aria-hidden="true" className="shrink-0" />
          </span>
        </span>
        <select
          aria-label="Inspect configuration"
          title="Choose a model and reasoning level"
          className="absolute inset-0 size-full cursor-pointer text-base opacity-0"
          value={pinned ? model.id : ''}
          onChange={(event) => onChoose(event.currentTarget.value, event.currentTarget)}
        >
          {!pinned && <option hidden disabled value="">{model.name}, {reasoningLevel(model)}</option>}
          {options}
        </select>
      </label>
      <dl data-axis={metric}>
        <div><dt>Intelligence</dt><dd>{value('intelligence')}</dd></div>
        <div><dt>{price}</dt><dd>{value('cost')}</dd></div>
        <div><dt>Tokens / task</dt><dd>{value('tokens')}</dd></div>
        <div><dt>Time / task</dt><dd>{value('time')}</dd></div>
      </dl>
      <div className="flex items-center justify-end">
        {pinned && (
          <button aria-label="Clear selected configuration" className="grid size-11 place-items-center rounded-full hover:bg-hover" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        )}
        <button aria-haspopup="dialog" aria-label="Configuration details" onClick={() => details.current?.showModal()} className="grid size-11 place-items-center rounded-full hover:bg-hover">
          <Info size={18} aria-hidden="true" />
        </button>
      </div>
      <dialog
        ref={details}
        closedby="any"
        aria-label="Configuration details"
        className="m-auto max-h-[80dvh] w-[340px] max-w-[calc(100vw-32px)] overflow-y-auto rounded-2xl border border-line bg-panel p-5 text-fg shadow-[var(--shadow-pop)] backdrop:bg-black/25"
        onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}
      >
        <ConfigurationDetails model={model} metric={metric} pinned scatter onClose={() => details.current?.close()} />
      </dialog>
    </>
  );
}
