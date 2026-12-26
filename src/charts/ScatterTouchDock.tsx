import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { KeyboardEvent, MutableRefObject, ReactNode, RefObject } from 'react';
import { Icon } from '../Icons';
import { X } from '../IconsExtra';
import { Logo } from '../Logo';
import { formatModelValue, metrics, shortName, type Metric } from '../formatModel';
import { modelColor } from '../model-presentation';
import { taskCostLabel } from '../pricing-store';
import { compareHref, preloadSection } from '../routes';
import type { Model } from '../data/schema';
import type { ScatterRow } from './scatter-geometry';
import { priceBasis, touchInsight } from './touch-insight';
import { shortEffortLabel, stepEffort, type ScatterPoint } from './touch-scrub';

const CompareIcon = () => (
  <Icon size={16} strokeWidth={1.9} aria-hidden="true">
    <path d="M4 8h15l-3.5-3.5M20 16H5l3.5 3.5" />
  </Icon>
);

const InfoIcon = () => (
  <Icon size={16} strokeWidth={1.9} aria-hidden="true">
    <circle cx="12" cy="12" r="9.5" />
    <path d="M12 16v-4.5M12 8h.01" />
  </Icon>
);

const CycleIcon = () => (
  <Icon size={12} strokeWidth={2.1} aria-hidden="true">
    <path d="m7 4-3 3 3 3M4 7h11a4 4 0 0 1 4 4" />
    <path d="m17 20 3-3-3-3M20 17H9a4 4 0 0 1-4-4" />
  </Icon>
);

type SheetComponent = (props: {
  model: Model;
  metric: Metric;
  rows: readonly Model[];
  subscription: boolean;
  buttonRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) => ReactNode;

/**
 * Fixed-height readout strip above the phone scatter plot.
 * Shows axis legend when idle and live model/effort/overlap controls when scrubbing or pinned,
 * keeping layout height constant across every state so the chart never jumps.
 */
export function ScatterTouchDock({
  activeModel,
  pinned,
  scrubbing,
  rows,
  metric,
  linear,
  labels,
  subscription,
  familyRows,
  overlapCluster,
  container,
  pinOrigin,
  DetailsSheet,
  warmInspector,
  onSelectEffort,
  onCycleCluster,
  onClose,
}: {
  activeModel: Model | null;
  pinned: Model | null;
  scrubbing: boolean;
  rows: readonly Model[];
  metric: Metric;
  linear: boolean;
  labels: boolean;
  subscription: boolean;
  familyRows: readonly ScatterRow[];
  overlapCluster: readonly ScatterPoint[];
  container: RefObject<HTMLDivElement | null>;
  pinOrigin: MutableRefObject<HTMLElement | SVGElement | null>;
  DetailsSheet?: SheetComponent;
  warmInspector?: () => void;
  onSelectEffort: (row: ScatterRow, viaTouch: boolean) => void;
  onCycleCluster: () => void;
  onClose: () => void;
}) {
  const dockRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const detailsButtonRef = useRef<HTMLButtonElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Close the details sheet automatically if the selection is cleared.
  useEffect(() => {
    if (!pinned && sheetOpen) setSheetOpen(false);
  }, [pinned, sheetOpen]);

  // Preserve keyboard focus origin (e.g. a score table row or SVG point) without stealing focus on touch.
  useEffect(() => {
    const dock = dockRef.current;
    if (!pinned || !dock) return;
    const from = document.activeElement;
    if (!(from instanceof HTMLElement || from instanceof SVGElement) || !container.current?.contains(from) || dock.contains(from)) return;
    if (!dock.checkVisibility()) return;
    pinOrigin.current = from;
    dock.focus({ preventScroll: true });
  }, [pinned?.id, container, pinOrigin]);

  // Allow smooth touch sliding across the reasoning level segmented track (like iOS UISegmentedControl).
  const familyRowsRef = useRef(familyRows);
  familyRowsRef.current = familyRows;
  const activeIdRef = useRef(activeModel?.id ?? null);
  activeIdRef.current = activeModel?.id ?? null;
  const selectEffortRef = useRef(onSelectEffort);
  selectEffortRef.current = onSelectEffort;
  const trackSlidRef = useRef(false);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    let sliding = false;
    let startX = 0;

    const pickAtClientX = (clientX: number) => {
      const rows = familyRowsRef.current;
      if (rows.length < 2) return;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(0.9999, (clientX - rect.left) / rect.width));
      const next = rows[Math.floor(ratio * rows.length)];
      if (next && next.id !== activeIdRef.current) {
        activeIdRef.current = next.id;
        selectEffortRef.current(next, true);
      }
    };

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      sliding = false;
      trackSlidRef.current = false;
      startX = event.touches[0]!.clientX;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      const touch = event.touches[0]!;
      if (!sliding && Math.abs(touch.clientX - startX) >= 6) {
        sliding = true;
        trackSlidRef.current = true;
      }
      if (!sliding) return;
      if (event.cancelable) event.preventDefault();
      pickAtClientX(touch.clientX);
    };

    const onTouchEnd = (event: TouchEvent) => {
      if (!sliding) return;
      if (event.cancelable) event.preventDefault();
      sliding = false;
    };

    track.addEventListener('touchstart', onTouchStart, { passive: true });
    track.addEventListener('touchmove', onTouchMove, { passive: false });
    track.addEventListener('touchend', onTouchEnd, { passive: false });
    track.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      track.removeEventListener('touchstart', onTouchStart);
      track.removeEventListener('touchmove', onTouchMove);
      track.removeEventListener('touchend', onTouchEnd);
      track.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [Boolean(activeModel) && familyRows.length > 1]);

  const handleTrackKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!activeModel || familyRows.length < 2) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const next = stepEffort(familyRows, activeModel.id, event.key === 'ArrowRight' ? 1 : -1);
    if (!next) return;
    event.preventDefault();
    onSelectEffort(next, false);
    const buttons = trackRef.current?.querySelectorAll<HTMLButtonElement>('button');
    const nextIndex = familyRows.findIndex((row) => row.id === next.id);
    buttons?.[nextIndex]?.focus({ preventScroll: true });
  };

  const axis = metric === 'cost'
    ? subscription ? 'Estimated subscription cost per task' : 'API cost per task'
    : metrics[metric].label;

  const clusterIndex = activeModel
    ? Math.max(0, overlapCluster.findIndex((point) => point.row.family === activeModel.family))
    : 0;

  const insight = useMemo(
    () => activeModel && touchInsight(activeModel, rows, metric, subscription),
    [activeModel, rows, metric, subscription],
  );

  const supportingMetric: Metric = metric === 'cost' ? 'tokensTotal' : 'cost';
  const supportingLabel = supportingMetric === 'cost' ? 'Cost' : 'Tokens';
  const compareUrl = pinned ? compareHref(pinned) : null;

  return (
    <div
      className="touch-dock"
      data-active={activeModel ? 'true' : undefined}
      data-scrubbing={scrubbing ? 'true' : undefined}
    >
      {activeModel ? (
        <aside
          ref={dockRef}
          className="touch-dock-active"
          data-placement="above"
          aria-label="Selected configuration"
          tabIndex={pinned ? 0 : undefined}
        >
          <div className="touch-dock-top">
            <div className="touch-dock-model">
              <Logo model={activeModel} size={17} />
              <strong style={{ color: `color-mix(in srgb, ${modelColor(activeModel)} 80%, var(--fg))` }}>
                {shortName(activeModel)}
              </strong>
            </div>
            <span className="touch-dock-score" title={metrics.intelligence.label}>
              {activeModel.intelligence != null ? activeModel.intelligence.toFixed(2) : '—'}
            </span>
            <span className="touch-dock-metric" title={metric === 'cost' ? taskCostLabel(activeModel) : metrics[metric].label}>
              {metric === 'cost' && subscription && `${priceBasis(activeModel)} `}
              {formatModelValue(activeModel, metric)}
            </span>
            {insight && (
              <>
                <span className="touch-dock-peer">
                  <span title={insight.peer}>vs {insight.peer}</span>
                  {insight.peerBasis && ` (${insight.peerBasis})`}
                </span>
                <span className="touch-dock-delta">{insight.score}</span>
                <span className="touch-dock-delta" data-tone={insight.tone}>{insight.resource}</span>
              </>
            )}
            {pinned && !scrubbing && (
              <div className="touch-dock-actions">
                <button
                  ref={detailsButtonRef}
                  type="button"
                  className="touch-dock-icon-btn"
                  aria-label="Configuration details"
                  aria-haspopup="dialog"
                  aria-expanded={sheetOpen}
                  onTouchStart={warmInspector}
                  onClick={() => {
                    warmInspector?.();
                    setSheetOpen(true);
                  }}
                >
                  <InfoIcon />
                </button>
                <button
                  type="button"
                  className="touch-dock-icon-btn"
                  aria-label="Clear selected configuration"
                  onClick={onClose}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
          <div className="touch-dock-bottom">
            {familyRows.length > 1 ? (
              <div
                ref={trackRef}
                className="touch-effort-track"
                role="group"
                aria-label={`${shortName(activeModel)} reasoning levels`}
                onKeyDown={handleTrackKeyDown}
              >
                {familyRows.map((row) => {
                  const active = row.id === activeModel.id;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      className="touch-effort-btn"
                      aria-pressed={active}
                      aria-label={`${row.effort === 'none' ? 'No reasoning' : `Reasoning: ${row.effortLabel}`}, score ${row.score.toFixed(2)}, ${formatModelValue(row, metric)}`}
                      onClick={() => {
                        if (trackSlidRef.current) {
                          trackSlidRef.current = false;
                          return;
                        }
                        if (row.id !== activeModel.id) onSelectEffort(row, true);
                      }}
                    >
                      <span className="touch-effort-pill">{shortEffortLabel(row.effort, row.effortLabel)}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="touch-dock-single">
                <span>{activeModel.effort === 'none' ? 'No reasoning' : `Reasoning: ${activeModel.effortLabel.toLowerCase()}`}</span>
                <span aria-hidden="true">·</span>
                <span>{supportingLabel}: <b>{formatModelValue(activeModel, supportingMetric)}</b></span>
              </div>
            )}
            {overlapCluster.length > 1 && (
              <button
                type="button"
                className="touch-cluster-btn"
                aria-label={`Next overlapping model (${clusterIndex + 1} of ${overlapCluster.length})`}
                onClick={onCycleCluster}
              >
                <span className="touch-cluster-pill">
                  <span>{clusterIndex + 1}/{overlapCluster.length}</span>
                  <CycleIcon />
                </span>
              </button>
            )}
            {pinned && compareUrl && !scrubbing && (
              <a
                href={compareUrl}
                className="touch-dock-icon-btn"
                aria-label={`Compare ${pinned.name}`}
                title={`Compare ${pinned.name}`}
                onPointerEnter={() => preloadSection(compareUrl)}
                onFocus={() => preloadSection(compareUrl)}
                onTouchStart={() => preloadSection(compareUrl)}
              >
                <CompareIcon />
              </a>
            )}
          </div>
          {sheetOpen && pinned && DetailsSheet && (
            <DetailsSheet
              model={pinned}
              metric={metric}
              rows={rows}
              subscription={subscription}
              buttonRef={detailsButtonRef}
              onClose={() => setSheetOpen(false)}
            />
          )}
        </aside>
      ) : (
        <div className="touch-dock-idle">
          <div className="touch-dock-caption">
            {axis} · {linear ? 'linear' : 'log'} scale
          </div>
          <div className="scatter-key touch-dock-key">
            <span>Lower reasoning levels</span>
            <span>{labels ? 'Highest shown in table' : 'Highest visible level'}</span>
          </div>
        </div>
      )}
    </div>
  );
}
