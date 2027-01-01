import { useEffect, useRef, useState } from 'preact/hooks';
import type { Model } from '../data/schema';

/** What the reader is pointing at. A pin survives until they clear it; the rest follow the pointer. */
type Selection =
  | { kind: 'none' }
  /** A score row, which stands for its whole model. */
  | { kind: 'family'; family: string }
  | { kind: 'hover'; id: string }
  | { kind: 'scrub'; id: string }
  /** `cluster` keeps the overlapping configurations in order while the reader steps through them. */
  | { kind: 'pin'; id: string; cluster?: readonly string[] };
type Pin = Extract<Selection, { kind: 'pin' }>;
type Preview = Extract<Selection, { kind: 'none' | 'family' | 'hover' }>;

const none = { kind: 'none' } as const satisfies Selection;

/** Every mouse move previews again, and only a new target should redraw the chart. */
function sameTarget(a: Selection, b: Selection) {
  const target = (selection: Selection) => ('id' in selection ? selection.id : 'family' in selection ? selection.family : null);
  return a.kind === b.kind && target(a) === target(b);
}

/** Selection state for one chart, plus the focus moves that go with pinning and closing. */
export function useSelection(rows: readonly Model[], highlighted: string | null) {
  const container = useRef<HTMLDivElement>(null);
  // The control that pinned the card, so closing the card returns focus to it.
  const origin = useRef<HTMLElement | SVGElement | null>(null);
  const [pin, setPin] = useState<Pin | null>(null);
  const [pointer, setPointer] = useState<Exclude<Selection, Pin>>(none);
  const find = (selection: Selection | null) => (selection && 'id' in selection ? rows.find((row) => row.id === selection.id) : undefined);
  // A filtered-out configuration keeps its pin, so it returns with the model. Until then the pointer takes over.
  const current: Selection = pin && find(pin) ? pin : 'id' in pointer && !find(pointer) ? none : pointer;
  const active = find(current) ?? null;
  const pinnedId = current.kind === 'pin' ? current.id : null;

  useEffect(() => {
    const from = document.activeElement;
    const card = container.current?.querySelector<HTMLElement>('[aria-label="Selected configuration"]');
    if (!pinnedId || !card || !container.current?.contains(from) || card.contains(from)) return;
    if (from instanceof HTMLElement || from instanceof SVGElement) origin.current = from;
    card.focus({ preventScroll: true });
  }, [pinnedId]);

  function select(next: Selection) {
    setPin(next.kind === 'pin' ? next : null);
    setPointer(next.kind === 'pin' ? none : next);
  }

  const family = active?.family ?? (current.kind === 'family' ? current.family : highlighted);
  return {
    container,
    current,
    active,
    pinned: current.kind === 'pin' ? active : null,
    /** The family to emphasize, if any of it is on the chart. */
    family: rows.some((row) => row.family === family) ? family : null,
    select,
    /** Hover and focus never replace a pin. */
    preview: (next: Preview) => { if (current.kind !== 'pin') setPointer((last) => (sameTarget(last, next) ? last : next)); },
    togglePin: (id: string) => select(id === pinnedId ? none : { kind: 'pin', id }),
    clear: () => {
      select(none);
      if (!pinnedId || !origin.current?.isConnected) return;
      origin.current.focus({ preventScroll: true });
      origin.current.scrollIntoView({ block: 'nearest' });
      origin.current = null;
    },
  };
}
export type ChartSelection = ReturnType<typeof useSelection>;

/** Pin on click, Enter, or Space. SVG groups get no key activation of their own. */
export function pinHandlers(id: string, { togglePin }: ChartSelection) {
  return {
    onClick: () => togglePin(id),
    onKeyDown: (event: { key: string; preventDefault: () => void }) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      togglePin(id);
    },
  };
}

/** Highlight a model's whole line while its score row is hovered or focused from the keyboard. */
export function familyPreview(family: string, { preview }: ChartSelection) {
  return {
    onPointerEnter: (event: { pointerType: string }) => { if (event.pointerType === 'mouse') preview({ kind: 'family', family }); },
    onPointerLeave: () => preview(none),
    onFocus: (event: { currentTarget: Element }) => { if (event.currentTarget.matches(':focus-visible')) preview({ kind: 'family', family }); },
    onBlur: () => preview(none),
  };
}
