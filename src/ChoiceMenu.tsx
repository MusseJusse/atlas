import { useEffect, useRef, useState } from 'preact/hooks';
import type { ReactNode } from 'react';
import { ChevronDown } from './Icons';

export type ChoiceOption<Id extends string> = {
  id: Id;
  label: string;
  divider?: boolean;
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

export function ChoiceMenu<Id extends string>({
  name,
  label,
  children,
  options,
  current,
  choose,
  side,
  align,
}: {
  /** Names the menu for screen readers, such as "Vertical axis". */
  name: string;
  /** The current choice, read after the name. It's also the visible text unless children replace it. */
  label: string;
  children?: ReactNode;
  options: readonly ChoiceOption<Id>[];
  current: Id;
  choose: (id: Id) => void;
  side: 'above' | 'below';
  align: 'start' | 'end';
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
      className="choice"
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
        className="menu-btn"
        aria-label={`${name}: ${label}`}
        onPointerEnter={warm}
        onFocus={warm}
        onTouchStart={warm}
      >
        {/* Two menus share a phone row, so a long label truncates instead of wrapping the row. */}
        {children ?? <span className="choice-lbl">{label}</span>}
        <ChevronDown size={14} aria-hidden="true" className="choice-chev" />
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
          close={close}
        />
      )}
    </details>
  );
}
