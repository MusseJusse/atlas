import { useLayoutEffect, useRef, useState } from 'preact/hooks';

export function useChartSize(enabled = true) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 960, height: 640 });
  useLayoutEffect(() => {
    if (!enabled) return;
    const element = ref.current;
    if (!element) return;
    const resize = (width: number, height: number) => {
      // Round down: a plot even a subpixel wider than its box overflows, and Windows draws a scrollbar for it.
      width = Math.floor(width);
      height = Math.floor(height);
      setSize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      );
    };
    const measure = () => resize(element.clientWidth, element.clientHeight);
    measure();
    // Fonts can finish after React starts. Recheck chart dimensions without delaying controls.
    document.fonts.addEventListener('loadingdone', measure);
    const observer = new ResizeObserver(([entry]) => {
      if (entry) resize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', measure);
    };
  }, [enabled]);
  return { ref, ...size };
}
