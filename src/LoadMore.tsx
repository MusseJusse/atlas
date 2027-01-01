import { useEffect, useRef } from 'preact/hooks';
import type { ReactNode } from 'react';

/** Sits after a partly shown list and asks for more once it nears the screen. Key it by the limit, so each step asks again. */
export function LoadMore({ onVisible, children }: { onVisible: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) onVisible(); }, { rootMargin: '800px' });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} className="py-1 text-center text-[11px] text-fg-3" aria-hidden="true">{children}</div>;
}
