import { useCallback, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import type { MouseEvent } from 'react';
import { metrics, type View } from '../chart-definitions';
import { chartDescending, type Settings } from '../state';
import { useScrollEdges } from '../useScrollEdges';
import type { Interactions } from './interactions';
import type { MeasuredRow } from './scatter-geometry';
import { barGeometry, combinedBarWidth, separateBarWidth } from './bar-geometry';
import { Bars, FixedBarAxis } from './Bars';
import './chart-extras.css';

export function BarChartView({
  rows,
  view,
  settings,
  width,
  height,
  interactions,
  pricingContext,
  onBackgroundClick,
}: {
  rows: MeasuredRow[];
  view: View;
  settings: Settings;
  width: number;
  height: number;
  interactions: Interactions;
  pricingContext?: string[];
  onBackgroundClick: (event: MouseEvent<SVGSVGElement>) => void;
}) {
  const plotWidth = useMemo(
    () =>
      settings.grouped && settings.combined
        ? combinedBarWidth(rows, width)
        : separateBarWidth(rows, width, settings.grouped),
    [rows, width, settings.grouped, settings.combined],
  );
  const barGeo = useMemo(
    () => barGeometry(rows, view.metric, plotWidth, height, settings.grouped, settings.descending ?? false, settings.combined),
    [rows, view.metric, plotWidth, height, settings.grouped, settings.descending, settings.combined],
  );
  const [overflow, updateOverflow, overflowRef] = useScrollEdges();
  const scroller = useRef<HTMLDivElement | null>(null);
  const scrollerRef = useCallback(
    (element: HTMLDivElement | null) => {
      scroller.current = element;
      return overflowRef(element);
    },
    [overflowRef],
  );
  const scrollable = plotWidth > width;
  const bestAtEnd = metrics[view.metric].higherIsBetter !== chartDescending(view.metric, false, settings.descending);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (scrollable && element) element.scrollLeft = bestAtEnd ? element.scrollWidth : 0;
  }, [scrollable, bestAtEnd, plotWidth, view.id]);

  return (
    <>
      <div
        className={`absolute inset-0 ${scrollable ? 'overflow-x-auto overflow-y-hidden [scrollbar-width:thin]' : 'overflow-hidden'} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent`}
        onScroll={(event) => updateOverflow(event.currentTarget)}
        ref={scrollerRef}
        style={{ scrollPaddingInline: `${barGeo.left + 8}px 8px` }}
        {...(scrollable ? { tabIndex: 0, role: 'region', 'aria-label': `${view.label}, scrolls sideways to show all ${barGeo.positioned.length} ${settings.grouped ? 'models' : 'configurations'}` } : {})}
      >
        <svg
          className="absolute inset-0 block size-full font-sans [&_g[role=button]:focus]:[outline:none]"
          style={{ width: plotWidth }}
          viewBox={`0 0 ${plotWidth} ${height}`}
          role="group"
          aria-label={`${view.label} by model`}
          onClick={onBackgroundClick}
        >
          <title>{view.label}{pricingContext ? ', estimated subscription pricing' : ', Artificial Analysis benchmarks'}</title>
          <desc>{pricingContext?.join(' ') ?? 'Artificial Analysis benchmark data.'}</desc>
          {pricingContext && <metadata>{JSON.stringify({ pricing: pricingContext })}</metadata>}
          <rect className="chart-background" width={plotWidth} height={height} fill="var(--panel)" />
          <Bars
            rows={rows}
            metric={view.metric}
            settings={settings}
            width={plotWidth}
            height={height}
            interactions={interactions}
            geometry={barGeo}
          />
        </svg>
      </div>
      {scrollable && overflow.start && <div aria-hidden="true" className="pointer-events-none absolute top-[25px] bottom-0 z-[1] w-3 bg-linear-to-r from-[var(--scroll-shadow)] to-transparent" style={{ left: barGeo.left }} />}
      {scrollable && overflow.end && <div aria-hidden="true" className="pointer-events-none absolute top-[25px] right-0 bottom-0 z-[1] w-3 bg-linear-to-l from-[var(--scroll-shadow)] to-transparent" />}
      {scrollable && (
        <FixedBarAxis left={barGeo.left} y={barGeo.y} ticks={barGeo.ticks} metric={view.metric} width={width} height={height} />
      )}
    </>
  );
}
