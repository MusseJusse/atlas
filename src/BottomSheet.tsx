import { useLayoutEffect, useRef } from 'preact/hooks';
import type { ReactNode } from 'react';

/** A phone dialog that slides up from the bottom. The native dialog traps focus, restores it, and closes on Escape. */
export function BottomSheet({ label, onClose, children }: {
  label: string;
  onClose: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    dialog.current?.showModal();
    // Turning the phone hides the button that opened the sheet, so the sheet must not stay behind.
    const wide = matchMedia('(min-width: 601px)');
    const close = () => dialog.current?.close();
    wide.addEventListener('change', close);
    return () => wide.removeEventListener('change', close);
  }, []);
  return (
    <dialog
      ref={dialog}
      className="m-0 mt-auto max-h-[85svh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-2xl border-0 bg-panel p-0 text-fg shadow-[var(--shadow-pop)] backdrop:bg-[rgb(9_14_26/0.4)] motion-safe:animate-[sheet-in_220ms_cubic-bezier(0.2,0.8,0.2,1)] motion-safe:backdrop:animate-[fade-in_220ms_ease-out]"
      aria-label={label}
      onClose={onClose}
      onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}
      onPointerDown={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
    >
      {children(() => dialog.current?.close())}
    </dialog>
  );
}
