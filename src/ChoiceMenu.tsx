import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { FocusEvent, KeyboardEvent, ReactNode, ToggleEvent } from 'react';
import { Check, ChevronDown } from './Icons';

/** State and closing behaviour for a <details> menu. Losing focus, Escape, or a press outside closes it. */
export function useDetailsMenu() {
  const menu = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const closeUnlessInside = (target: EventTarget | null) => {
    if (menu.current && target instanceof Node && !menu.current.contains(target)) menu.current.open = false;
  };
  // Before paint, so a press right after opening already closes the menu.
  useLayoutEffect(() => {
    if (!open) return;
    const press = (event: PointerEvent) => closeUnlessInside(event.target);
    document.addEventListener('pointerdown', press);
    return () => document.removeEventListener('pointerdown', press);
  }, [open]);
  const close = () => {
    if (!menu.current) return;
    menu.current.querySelector('summary')?.focus({ preventScroll: true });
    menu.current.open = false;
  };
  const details = {
    ref: menu,
    onToggle: (event: ToggleEvent<HTMLDetailsElement>) => setOpen(event.currentTarget.open),
    onBlur: (event: FocusEvent) => closeUnlessInside(event.relatedTarget),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !open) return;
      close();
      event.stopPropagation();
    },
  };
  return { open, close, details };
}

export function ChoiceMenu<Id extends string>({ name, label, short = label, options, current, choose, align }: {
  /** Names the menu for screen readers, such as "Vertical axis". */
  name: string;
  /** The current choice, read after the name. */
  label: string;
  /** Visible text when the label is too long for the toolbar. */
  short?: ReactNode;
  options: readonly (readonly [id: Id, label: string])[];
  current: Id;
  choose: (id: Id) => void;
  align: 'start' | 'end';
}) {
  const { open, close, details } = useDetailsMenu();
  return (
    <details {...details} className="choice">
      <summary className="menu-btn" aria-label={`${name}: ${label}`}>
        <span className="choice-lbl">{short}</span>
        <ChevronDown size={14} aria-hidden="true" className="choice-chev" />
      </summary>
      {open && (
        <div className={`choice-panel choice-${align}`} role="group" aria-label={name} tabIndex={-1}>
          {options.map(([id, text]) => (
            <button key={id} className="choice-option" aria-pressed={id === current} onClick={() => {
              close();
              choose(id);
            }}>
              <Check size={14} aria-hidden="true" className={id === current ? '' : 'choice-off'} />
              {text}
            </button>
          ))}
        </div>
      )}
    </details>
  );
}
