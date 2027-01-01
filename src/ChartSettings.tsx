import { useState } from 'preact/hooks';
import type { ReactNode } from 'react';
import { BottomSheet } from './BottomSheet';
import { useDetailsMenu } from './ChoiceMenu';
import { subscriptionProviders, subscriptionSource } from './data/subscriptions';
import { formatUtcDate } from './formatDate';
import { Check, ChevronDown, Settings2 } from './Icons';
import { sortOrder, type Settings, type UpdateSettings } from './settings';
import type { View } from './views';

type Props = { settings: Settings; update: UpdateSettings; view: View; phone: boolean };

// The desktop menu and the phone sheet share these, and phones get larger rows.
const menuItem = 'inline-flex min-h-10 w-full items-center gap-2.5 rounded-md px-2 text-[13px] text-fg hover:bg-hover phone:min-h-11 phone:text-[15px]';
const menuLabel = 'px-2 pt-3 pb-1 text-[13px] font-[600] text-fg phone:text-[15px]';
const note = 'mt-1 mb-0 text-[12px] leading-5 text-fg-2';

function CheckBox({ checked }: { checked: boolean }) {
  return <span className={checked ? 'chk chk-on' : 'chk'} aria-hidden="true">{checked && <Check size={11} strokeWidth={3} />}</span>;
}

function Toggle({ checked, onChange, className = menuItem, ...props }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
  disabled?: boolean;
  title?: string;
  children: ReactNode;
}) {
  return (
    <button {...props} className={`${className} disabled:opacity-50`} aria-pressed={checked} onClick={() => onChange(!checked)}>
      <CheckBox checked={checked} />
      {props.children}
    </button>
  );
}

/** Two exclusive choices side by side. */
function Segments<Value extends string>({ label, value, options, onChange, className = '' }: {
  label: string;
  value: Value;
  options: readonly (readonly [value: Value, text: string])[];
  onChange: (value: Value) => void;
  className?: string;
}) {
  return (
    <div className={`seg-track ${className}`} role="group" aria-label={label}>
      {options.map(([option, text]) => (
        // Choosing the current value again must not turn a default into a saved choice.
        <button key={option} className="seg-btn seg-scale" aria-pressed={option === value} onClick={() => { if (option !== value) onChange(option); }}>{text}</button>
      ))}
    </div>
  );
}

export function FrontierToggle({ settings, update, className }: Pick<Props, 'settings' | 'update'> & { className: string }) {
  return (
    <Toggle className={className} title="Highlight configurations that no other beats on both axes." checked={settings.frontier} onChange={(frontier) => update({ frontier })}>
      Frontier
    </Toggle>
  );
}

export function ScaleToggle({ settings: { linear }, update, view }: Omit<Props, 'phone'>) {
  return (
    <Segments label={`${view.label} axis scale`} value={linear.includes(view.id) ? 'linear' : 'log'} options={[['linear', 'Linear'], ['log', 'Log']]}
      onChange={(scale) => update({ linear: scale === 'linear' ? [...linear, view.id] : linear.filter((other) => other !== view.id) })} />
  );
}

/** Everything that applies to the visible chart type. */
function ChartOptions({ settings, update, view, phone }: Props) {
  return (
    <>
      {view.metric === 'cost' && <PricingOptions pricing={settings.pricing} update={update} />}
      <span className={menuLabel}>{view.mode === 'scatter' ? 'Scatter chart' : phone ? 'Ranking' : 'Bar chart'}</span>
      {view.mode === 'scatter' ? (
        <>
          {phone && (
            <>
              <FrontierToggle settings={settings} update={update} className={menuItem} />
              <div className="sheet-scale">Scale<ScaleToggle settings={settings} update={update} view={view} /></div>
            </>
          )}
          <Toggle checked={settings.labels} onChange={(labels) => update({ labels })}>Model table</Toggle>
        </>
      ) : (
        <>
          <Toggle checked={settings.bars !== 'separate'} onChange={(grouped) => update({ bars: grouped ? 'grouped' : 'separate' })}>Group by model</Toggle>
          {!phone && (
            <Toggle title={settings.bars === 'separate' ? 'Group by model to combine reasoning bars.' : 'Combine reasoning configurations into one bar per model.'}
              checked={settings.bars === 'combined'} disabled={settings.bars === 'separate'} onChange={(combined) => update({ bars: combined ? 'combined' : 'grouped' })}>
              Combine reasoning bars
            </Toggle>
          )}
          <Segments className="mx-2 mt-2 mb-1 w-[calc(100%-16px)]" label="Order" value={sortOrder(view.metric, phone, settings.sort)}
            options={[['desc', 'Highest first'], ['asc', 'Lowest first']]} onChange={(sort) => update({ sort })} />
        </>
      )}
    </>
  );
}

function PricingOptions({ pricing, update }: { pricing: Settings['pricing']; update: UpdateSettings }) {
  const change = (patch: Partial<Settings['pricing']>) => update({ pricing: { ...pricing, ...patch } });
  return (
    <div className="w-full shrink-0 border-b border-line px-2 pt-2 pb-4 text-[13px]">
      <h3 className="m-0 text-[13px] font-[600] text-fg phone:text-[15px]">Task cost</h3>
      <p className={`${note} mb-3 phone:text-[13px]`}>Applies to cost charts. Subscription costs are estimates.</p>
      <Segments className="phone:[&>button]:text-[14px]" label="Task cost" value={pricing.mode} options={[['api', 'API prices'], ['subscription', 'Subscription']]} onChange={(mode) => change({ mode })} />
      {pricing.mode === 'subscription' && (
        <div className="mt-4">
          <div className="grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-3 gap-y-2 max-[360px]:grid-cols-1 max-[360px]:gap-y-1">
            {subscriptionProviders.map(({ id, name, plans }) => (
              <label key={id} className="contents">
                <span className="text-[12px] text-fg-2">{name}</span>
                <span className="relative flex min-w-0">
                  <select
                    className="min-h-9 w-full min-w-0 appearance-none rounded-md border border-line-2 bg-panel pr-8 pl-2.5 text-[13px] text-fg hover:border-control-border mobile:min-h-11 mobile:text-[16px] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                    value={pricing.plans[id] ?? ''}
                    onChange={(event) => {
                      const { [id]: _previous, ...others } = pricing.plans;
                      change({ plans: event.target.value ? { ...others, [id]: event.target.value } : others });
                    }}
                  >
                    <option value="">Default for each model</option>
                    {plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.id}, ${plan.feeUsd}/mo</option>)}
                  </select>
                  <ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-fg-3" />
                </span>
              </label>
            ))}
          </div>
          <Toggle className={`${menuItem} mt-3 -ml-2`} checked={pricing.countResets} onChange={(countResets) => change({ countResets })}>Count bonus resets</Toggle>
          <p className={note}>Counts confirmed resets in the 30 days before capture. Excludes banked and unconfirmed resets.</p>
          <p className={note}>
            <a className="underline underline-offset-4 hover:text-accent" href="https://mypriors.com/benchmarks/subscription-token-price" target="_blank" rel="noreferrer">
              MyPriors prices, {formatUtcDate(subscriptionSource.capturedAt)}
            </a>
          </p>
        </div>
      )}
    </div>
  );
}

/** The gear above 600px, which opens a menu. */
export function ChartSettingsMenu(props: Props) {
  const { open, details } = useDetailsMenu();
  return (
    <details {...details} className="gear-wrap">
      <summary className="gear-btn" aria-label="Chart settings" title="Chart settings"><Settings2 size={17} aria-hidden="true" /></summary>
      {open && (
        <div
          className={`absolute top-[calc(100%+6px)] right-0 z-20 flex ${props.view.metric === 'cost' ? 'w-[344px]' : 'w-[240px]'} max-h-[calc(100dvh-180px)] max-w-[calc(100vw-64px)] scroll-fade flex-col [outline:none] items-start gap-0.5 overflow-y-auto overscroll-contain rounded-xl p-2 shadow-[var(--shadow-pop)]`}
          aria-label="Chart settings"
          tabIndex={-1}
        >
          <ChartOptions {...props} />
        </div>
      )}
    </details>
  );
}

/** The gear on phones, which opens a bottom sheet. */
export function ChartSettingsSheet(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="phone-gear" aria-label="Chart settings" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <Settings2 size={18} aria-hidden="true" />
      </button>
      {open && (
        <BottomSheet label="Chart settings" onClose={() => setOpen(false)}>
          {(close) => (
            <>
              <div className="sticky top-0 z-[1] flex h-14 items-center border-b border-line bg-panel px-4">
                <h2 className="flex-1 text-[17px] font-[650]">Chart settings</h2>
                <button className="-mr-2.5 inline-flex h-11 items-center rounded-md px-2.5 text-[15px] font-[550] text-accent hover:bg-hover" onClick={close}>Done</button>
              </div>
              <div className="flex flex-col items-start gap-0.5 px-2 pt-2 pb-[calc(20px+env(safe-area-inset-bottom))]"><ChartOptions {...props} /></div>
            </>
          )}
        </BottomSheet>
      )}
    </>
  );
}
