import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { FocusEvent, KeyboardEvent, ReactNode, ToggleEvent } from 'react';
import { Check, ChevronDown } from './Icons';

export type ChoiceOption<Id extends string> = {
  id: Id;
  label: string;
  divider?: boolean;
};

/** State and closing behavior for a <details> menu: blur, Escape, or a press outside closes it. */
export function useDetailsMenu() {
  const menu = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);

  // Before paint, so a press right after opening already closes the menu.
  useLayoutEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && menu.current && !menu.current.contains(event.target)) menu.current.open = false;
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const close = () => {
    if (menu.current) menu.current.open = false;
  };
  const details = {
    ref: menu,
    onToggle: (event: ToggleEvent<HTMLDetailsElement>) => setOpen(event.currentTarget.open),
    onBlur: (event: FocusEvent) => {
      const next = event.relatedTarget;
      if (menu.current?.open && next instanceof Node && !menu.current.contains(next)) close();
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === 'Escape' && menu.current?.open) {
        close();
        menu.current.querySelector('summary')?.focus();
        event.stopPropagation();
      }
    },
  };
  return { menu, open, close, details };
}

export function ChoiceMenu<Id extends string>({
  name,
  label,
  children,
  options,
  current,
  choose,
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
  align: 'start' | 'end';
}) {
  const { menu, open, close, details } = useDetailsMenu();
  return (
    <details {...details} className="choice">
      <summary className="menu-btn" aria-label={`${name}: ${label}`}>
        {/* Two menus share a phone row, so a long label truncates instead of wrapping the row. */}
        {children ?? <span className="choice-lbl">{label}</span>}
        <ChevronDown size={14} aria-hidden="true" className="choice-chev" />
      </summary>
      {open && (
        <div className={`choice-panel choice-${align}`} role="group" aria-label={name} tabIndex={-1}>
          {options.flatMap((option) => [
            ...(option.divider ? [<span key={`${option.id}-sep`} role="separator" className="choice-sep" />] : []),
            <button
              key={option.id}
              className="choice-option"
              aria-pressed={option.id === current}
              onClick={() => {
                menu.current?.querySelector('summary')?.focus({ preventScroll: true });
                choose(option.id);
                close();
              }}
            >
              <Check size={14} aria-hidden="true" className={option.id === current ? '' : 'choice-off'} />
              {option.label}
            </button>,
          ])}
        </div>
      )}
    </details>
  );
}
