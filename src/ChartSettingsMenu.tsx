import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { ReactNode, RefObject } from 'react';
import { PricingControls } from './PricingControls';
import { Selection } from './Selection';
import { segment, segments } from './segments';
import type { Settings } from './state';
import './charts/chart-extras.css';

// The desktop menu and the phone sheet share these, and phones get larger rows.
export const menuItem = 'inline-flex min-h-10 w-full items-center gap-2.5 rounded-md px-2 text-[13px] text-fg hover:bg-hover phone:min-h-11 phone:text-[15px]';
const menuLabel = 'px-2 pb-1 text-[13px] font-[600] text-fg phone:text-[15px]';

export type ChartOptionsProps = {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  descending: boolean;
  pricing: boolean;
  /** Only the options for the visible chart type are shown. */
  scatter: boolean;
  /** Phones show bar charts as rankings, which cannot combine reasoning bars. */
  ranking: boolean;
};

/** The chart settings list, shared by the desktop menu and the phone sheet. */
export function ChartOptionsItems({ settings, update, descending, pricing, scatter, ranking, children }: ChartOptionsProps & {
  /** Extra scatter options, listed above Model labels. */
  children?: ReactNode;
}) {
  return (
    <>
      {pricing && <PricingControls settings={settings} update={update} />}
      {scatter ? (
        <>
          <span className={`${menuLabel} ${pricing ? 'pt-3' : 'pt-2'}`}>Scatter chart</span>
          {children}
          <button
            className={menuItem}
            aria-pressed={settings.labels}
            onClick={() => update({ labels: !settings.labels })}
          >
            <Selection checked={settings.labels} />
            Model labels
          </button>
        </>
      ) : (
        <>
          <span className={`${menuLabel} ${pricing ? 'pt-3' : 'pt-2'}`}>{ranking ? 'Ranking' : 'Bar chart'}</span>
          <button
            className={menuItem}
            aria-pressed={settings.grouped}
            onClick={() => update({ grouped: !settings.grouped })}
          >
            <Selection checked={settings.grouped} />
            Group by model
          </button>
          {!ranking && <button
            className={`${menuItem} disabled:opacity-50 disabled:hover:bg-transparent`}
            aria-pressed={settings.combined}
            disabled={!settings.grouped}
            title={settings.grouped ? 'Combine reasoning configurations into one bar per model.' : 'Group by model to combine reasoning bars.'}
            onClick={() => update({ combined: !settings.combined })}
          >
            <Selection checked={settings.combined} />
            Combine reasoning bars
          </button>}
          <div className={`${segments} mx-2 mt-2 mb-1 w-[calc(100%-16px)]`} role="group" aria-label={ranking ? 'Ranking order' : 'Bar order'}>
            {/* Re-selecting the current order must not pin it, or lower-is-better charts lose their default. */}
            <button className={segment} aria-pressed={descending} onClick={() => { if (!descending) update({ descending: true }); }}>
              Highest first
            </button>
            <button className={segment} aria-pressed={!descending} onClick={() => { if (descending) update({ descending: false }); }}>
              Lowest first
            </button>
          </div>
        </>
      )}
    </>
  );
}

export function ChartOptionsPanel({
  menuRef,
  ...props
}: Omit<ChartOptionsProps, 'ranking'> & { menuRef: RefObject<HTMLDetailsElement | null> }) {
  const panelRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menuRef.current;
    const panel = panelRef.current;
    if (!element || !panel) return;
    const fitMenu = () => {
      const feed = element.closest('section')?.parentElement?.getBoundingClientRect();
      const stickyBottom = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
      const trigger = element.getBoundingClientRect();
      const below = Math.min(window.innerHeight, feed?.bottom ?? window.innerHeight) - trigger.bottom - 18;
      const above = trigger.top - Math.max(0, feed?.top ?? 0, stickyBottom) - 18;
      const next = below >= 240 || below >= above ? 'below' : 'above';
      panel.style.top = next === 'below' ? 'calc(100% + 6px)' : '';
      panel.style.bottom = next === 'above' ? 'calc(100% + 6px)' : '';
      element.style.setProperty('--chart-menu-height', `${Math.max(0, next === 'below' ? below : above)}px`);
    };
    fitMenu();
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !element.contains(event.target)) element.open = false;
    };
    let raf = 0;
    const onResize = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        fitMenu();
      });
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', onResize);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [menuRef]);
  return (
    <div
      ref={panelRef}
      className={`absolute top-[calc(100%+6px)] right-0 z-20 flex ${props.pricing ? 'w-[344px]' : 'w-[240px]'} max-w-[calc(100vw-64px)] scroll-fade flex-col [outline:none] items-start gap-0.5 overflow-y-auto overscroll-contain rounded-xl p-2 shadow-[var(--shadow-pop)]`}
      style={{ maxHeight: 'var(--chart-menu-height, 60dvh)' }}
      aria-label="Chart settings"
      tabIndex={-1}
    >
      <ChartOptionsItems {...props} ranking={false} />
    </div>
  );
}

export function ChartSettingsDialog({
  phone,
  buttonRef,
  onClose,
  children,
  ...props
}: Omit<ChartOptionsProps, 'ranking'> & {
  phone: boolean;
  buttonRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  children?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const backdropPress = useRef(false);
  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    if (!phone) dialog.current?.close();
  }, [phone]);
  return (
    <dialog
      ref={dialog}
      className="m-0 mt-auto max-h-[85svh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-2xl border-0 bg-panel p-0 text-fg shadow-[var(--shadow-pop)] backdrop:bg-[rgb(9_14_26/0.4)] motion-safe:animate-[sheet-in_220ms_cubic-bezier(0.2,0.8,0.2,1)] motion-safe:backdrop:animate-[fade-in_220ms_ease-out]"
      aria-labelledby="chart-settings-title"
      onClose={() => {
        onClose();
        (phone ? buttonRef.current : document.querySelector<HTMLElement>('summary[aria-label="Chart settings"]'))?.focus();
      }}
      onPointerDown={(event) => { backdropPress.current = event.target === event.currentTarget; }}
      onClick={(event) => { if (backdropPress.current && event.target === event.currentTarget) event.currentTarget.close(); }}
    >
      <div className="sticky top-0 z-[1] flex h-14 items-center border-b border-line bg-panel px-4">
        <h2 id="chart-settings-title" className="flex-1 text-[17px] font-[650]">Chart settings</h2>
        <button className="-mr-2.5 inline-flex h-11 items-center rounded-md px-2.5 text-[15px] font-[550] text-accent hover:bg-hover" onClick={() => dialog.current?.close()}>
          Done
        </button>
      </div>
      <div className="flex flex-col items-start gap-0.5 px-2 pt-2 pb-[calc(20px+env(safe-area-inset-bottom))]">
        <ChartOptionsItems {...props} ranking>
          {children}
        </ChartOptionsItems>
      </div>
    </dialog>
  );
}
