import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

let hydrated = false;

/** False during the first render, so its markup matches the generated HTML until the viewport can be measured. */
export function useHydrated() {
  const [ready, setReady] = useState(hydrated);
  useEffect(() => {
    hydrated = true;
    setReady(true);
  }, []);
  return ready;
}

export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches);
  useLayoutEffect(() => {
    const media = matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** Whole pixels, because a plot even a subpixel wider than its box overflows and shows a scrollbar on Windows. */
export function useElementSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 960, height: 640 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      setSize((current) => (current.width === width && current.height === height ? current : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, ...size };
}

/** Close a dialog with a press that starts and ends on its backdrop, so dragging out of a text field leaves it open. */
export function useBackdropClose() {
  const pressed = useRef(false);
  return {
    onPointerDown: (event: { target: EventTarget; currentTarget: EventTarget }) => { pressed.current = event.target === event.currentTarget; },
    // The dialog takes the whole click. Closing any earlier would land it on the page behind.
    onClick: (event: { target: EventTarget; currentTarget: HTMLDialogElement }) => {
      if (pressed.current && event.target === event.currentTarget) event.currentTarget.close();
    },
  };
}

/** Run `open` on a plain `/` press outside a text field or an open dialog. */
export function useSearchShortcut(open: () => void) {
  const latest = useRef(open);
  latest.current = open;
  // A layout effect, so a `/` pressed right after Escape still counts.
  useLayoutEffect(() => {
    const press = (event: KeyboardEvent) => {
      const typing = event.target instanceof Element && event.target.matches('input, textarea, select');
      if (event.key !== '/' || typing || event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      latest.current();
    };
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, []);
}
