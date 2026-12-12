import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect } from 'preact/hooks';
import { Check } from './Icons';
import type { ChoiceOption } from './ChoiceMenu';
import './charts/chart-extras.css';

export function ChoiceMenuPanel<Id extends string>({
  menuRef,
  name,
  options,
  current,
  choose,
  side,
  align,
  full,
  close,
}: {
  menuRef: RefObject<HTMLDetailsElement | null>;
  name: string;
  options: readonly ChoiceOption<Id>[];
  current: Id | null;
  choose: (id: Id) => void;
  side: 'above' | 'below';
  align: 'start' | 'end';
  full: boolean;
  close: () => void;
}) {
  useLayoutEffect(() => {
    const element = menuRef.current;
    if (!element || full) return;
    const panel = element.querySelector<HTMLElement>('[role="group"]');
    if (!panel) return;
    const fitMenu = () => {
      const trigger = element.getBoundingClientRect();
      const spaceRight = window.innerWidth - trigger.left;
      const spaceLeft = trigger.right;
      const edge = align === 'start'
        ? (spaceRight >= 220 || spaceRight >= spaceLeft ? 'start' : 'end')
        : (spaceLeft >= 220 || spaceLeft >= spaceRight ? 'end' : 'start');
      panel.style.left = edge === 'start' ? '0' : '';
      panel.style.right = edge === 'end' ? '0' : '';
    };
    fitMenu();
    let raf = 0;
    const onResize = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        fitMenu();
      });
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [menuRef, align, full]);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && menuRef.current && !menuRef.current.contains(event.target)) {
        menuRef.current.open = false;
      }
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [menuRef]);

  return (
    <div
      className={`absolute ${side === 'below' ? 'top-[calc(100%+6px)]' : 'bottom-[calc(100%+6px)]'} ${full ? 'inset-x-0' : `w-[220px] ${align === 'start' ? 'left-0' : 'right-0'}`} z-20 flex flex-col gap-0.5 rounded-xl bg-panel p-1.5 [box-shadow:var(--shadow-pop)] [outline:none]`}
      role="group"
      aria-label={name}
      tabIndex={-1}
    >
      {options.flatMap((option) => [
        ...(option.divider ? [<span key={`${option.id}-sep`} role="separator" className="mx-1 my-1 h-px bg-line" />] : []),
        <button
          key={option.id}
          className="group inline-flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] text-fg hover:bg-hover aria-pressed:font-[560] aria-pressed:text-accent phone:min-h-11 phone:text-[14px]"
          aria-pressed={option.id === current}
          onClick={() => {
            menuRef.current?.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true });
            choose(option.id);
            close();
          }}
        >
          {option.icon ?? <Check size={14} aria-hidden="true" className={option.id === current ? '' : 'invisible'} />}
          {option.label}
          {option.detail && <span className="ml-auto">{option.detail}</span>}
        </button>,
      ])}
    </div>
  );
}
