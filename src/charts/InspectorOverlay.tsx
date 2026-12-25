import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { CSSProperties, MutableRefObject, RefObject } from 'react';
import type { Metric } from '../chart-definitions';
import type { Model } from '../data/schema';
import type { ScatterGeometry } from './scatter-geometry';
import { ConfigurationDetails } from './ConfigurationDetails';
import { placeCard } from './card-placement';
import './chart-extras.css';

export function InspectorOverlay({
  detailsBelow,
  activeModel,
  pinned,
  rows,
  mode,
  metric,
  subscription,
  descending,
  width,
  height,
  scatterGeo,
  container,
  pinOrigin,
  onClose,
}: {
  detailsBelow: boolean;
  activeModel: Model;
  pinned: Model | null;
  rows: readonly Model[];
  mode: 'scatter' | 'bars';
  metric: Metric;
  subscription: boolean;
  descending: boolean | null;
  width: number;
  height: number;
  scatterGeo: ScatterGeometry | null;
  container: RefObject<HTMLDivElement | null>;
  pinOrigin: MutableRefObject<HTMLElement | SVGElement | null>;
  onClose: () => void;
}) {
  const belowCard = useRef<HTMLElement>(null);
  const overlay = useRef<HTMLElement>(null);
  const gutter = scatterGeo ? width - scatterGeo.right : 24;
  const compactCard = useMemo<CSSProperties>(() => (width < 760 ? { width: 200, padding: 12 } : {}), [width]);
  const corners = useMemo(
    () => ({
      'bottom-right': { right: gutter, bottom: 74, maxHeight: 'calc(100% - 82px)', ...compactCard },
      'top-left': { left: 64, top: 34, maxHeight: 'calc(100% - 42px)', ...compactCard },
      'top-right': { right: gutter, top: 34, maxHeight: 'calc(100% - 42px)', ...compactCard },
      'bottom-left': { left: 64, bottom: 74, maxHeight: 'calc(100% - 82px)', ...compactCard },
    }) satisfies Record<string, CSSProperties>,
    [gutter, compactCard],
  );
  const [placement, setPlacement] = useState<CSSProperties>(corners['bottom-right']);

  useEffect(() => {
    const card = detailsBelow ? belowCard.current : overlay.current;
    if (!pinned || !card) return;
    if (detailsBelow) card.scrollIntoView({ block: 'nearest' });
    const from = document.activeElement;
    if (!(from instanceof HTMLElement || from instanceof SVGElement) || !container.current?.contains(from) || card.contains(from)) return;
    if (!card.checkVisibility()) return;
    pinOrigin.current = from;
    card.focus({ preventScroll: true });
  }, [detailsBelow, pinned?.id]);

  useLayoutEffect(() => {
    const card = overlay.current;
    if (!scatterGeo || !card) return;
    const points = scatterGeo.points.map((point) => ({
      x: point.x,
      y: point.y,
      selected: point.row.id === activeModel.id,
    }));
    setPlacement(placeCard({
      corners: Object.values(corners),
      points,
      plot: { width, height },
      card: { width: card.offsetWidth, height: card.offsetHeight },
      compact: compactCard,
    }));
  }, [scatterGeo, activeModel.id, rows, mode, metric, subscription, width, height, corners, compactCard]);

  if (detailsBelow && pinned) {
    return (
      <aside ref={belowCard} className="configuration-details scroll-mt-[calc(var(--header-height)+12px)]" data-placement="below" aria-label="Selected configuration" tabIndex={0}>
        <ConfigurationDetails model={activeModel} metric={metric} rows={rows} mode={mode} subscription={subscription} pinned onClose={onClose} />
      </aside>
    );
  }
  return (
    <aside
      ref={overlay}
      className={`configuration-details scroll-fade${pinned ? '' : ' pointer-events-none'}`}
      data-placement={scatterGeo ? undefined : descending ? 'top-right' : 'top-left'}
      style={scatterGeo ? placement : undefined}
      aria-label="Selected configuration"
      tabIndex={pinned ? 0 : undefined}
    >
      <ConfigurationDetails
        model={activeModel}
        metric={metric}
        rows={rows}
        mode={mode}
        subscription={subscription}
        pinned={Boolean(pinned)}
        onClose={onClose}
      />
    </aside>
  );
}
