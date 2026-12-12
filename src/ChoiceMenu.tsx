import { useEffect, useRef, useState } from 'preact/hooks';
import type { ReactNode } from 'react';
import { ChevronDown } from './Icons';

export type ChoiceOption<Id extends string> = {
  id: Id;
  label: string;
  divider?: boolean;
  icon?: ReactNode;
  /** Right-aligned extra, such as the model a use case recommends. */
  detail?: ReactNode;
};

type PanelModule = typeof import('./ChoiceMenuPanel');
let panelMod: PanelModule | null = null;
let panelPromise: Promise<PanelModule> | null = null;
function loadPanel() {
  if (panelMod) return Promise.resolve(panelMod);
  if (!panelPromise) {
    panelPromise = import('./ChoiceMenuPanel').then(
      (mod) => {
        panelMod = mod;
        return mod;
      },
      (error) => {
        panelPromise = null;
        throw error;
      },
    );
  }
  return panelPromise;
}

/** A button that opens a list of choices. Axis titles use it, and so does the phone Best for picker on Vibes. */
export function ChoiceMenu<Id extends string>({
  name,
  label,
  children,
  options,
  current,
  choose,
  side,
  align,
  full = false,
}: {
  /** Names the menu for screen readers, such as "Vertical axis". */
  name: string;
  /** The current choice, read after the name. It's also the visible text unless children replace it. */
  label: string;
  children?: ReactNode;
  options: readonly ChoiceOption<Id>[];
  current: Id | null;
  choose: (id: Id) => void;
  side: 'above' | 'below';
  align: 'start' | 'end';
  /** Stretch the button and its list to the full width of the container. */
  full?: boolean;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const [mod, setMod] = useState(panelMod);

  useEffect(() => {
    if (!open || mod) return;
    let active = true;
    void loadPanel().then((loaded) => { if (active) setMod(loaded); });
    return () => { active = false; };
  }, [open, mod]);

  const warm = !mod ? () => void loadPanel().then(setMod).catch(() => {}) : undefined;
  const close = () => {
    if (menu.current) menu.current.open = false;
  };
  const Panel = mod?.ChoiceMenuPanel;

  return (
    <details
      ref={menu}
      data-choice-menu="true"
      className={`group relative ${full ? 'w-full' : 'shrink-0 phone:min-w-0 phone:shrink'}`}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      onClickCapture={(event) => {
        if (!menu.current?.open && event.target instanceof Element && event.target.closest('summary')) warm?.();
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (menu.current?.open && next instanceof Node && !menu.current.contains(next)) close();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && menu.current?.open) {
          close();
          menu.current.querySelector('summary')?.focus();
          event.stopPropagation();
        }
      }}
    >
      <summary
        className={full ? 'menu-btn menu-btn-full' : 'menu-btn'}
        aria-label={`${name}: ${label}`}
        onPointerEnter={warm}
        onFocus={warm}
        onTouchStart={warm}
      >
        {/* Two menus share a phone row, so a long label truncates instead of wrapping the row. */}
        {full ? <span className="flex min-w-0 flex-1 items-center gap-1.5">{children ?? label}</span> : children ?? <span className="truncate">{label}</span>}
        <ChevronDown size={14} aria-hidden="true" className="shrink-0 text-fg-2 group-open:rotate-180 group-open:text-accent" />
      </summary>
      {open && Panel && (
        <Panel
          menuRef={menu}
          name={name}
          options={options}
          current={current}
          choose={choose}
          side={side}
          align={align}
          full={full}
          close={close}
        />
      )}
    </details>
  );
}
