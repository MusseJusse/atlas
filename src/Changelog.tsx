import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useTransition } from 'react';
import { flushSync } from 'react-dom';
import { ChevronDown } from './Icons';
import bundledHistory from 'virtual:changelog';
import archiveUrl from 'virtual:changelog-archive-url';
import {
  decodeChangelogArchive,
  fieldLabels,
  type ChangeCounts,
  type ChangeKind,
  type ChangelogArchive,
  type EncodedChangelogArchive,
  type FieldChange,
  type ModelChange,
  type SummaryChangeBatch,
  type SummaryChangeHistory,
} from './data/changelog';
import { formatUtcDate, formatUtcDateTime } from './formatDate';
import { SiteHeader } from './SiteHeader';
import { usePage } from './usePage';
import { useHydrated } from './useHydrated';
import { shortName } from './model-presentation';
import { format } from './formatModel';
import { segment, segments } from './segments';
import './changelog.css';

const filters = [
  { id: 'all', label: 'All changes' },
  { id: 'added', label: 'Added' },
  { id: 'updated', label: 'Updated' },
  { id: 'removed', label: 'Removed' },
] as const;
type Filter = (typeof filters)[number]['id'];

/**
 * Added and Removed stay small enough to mount whole (preserving native Ctrl+F across every row).
 * Large archive filters (All changes / Updated, 11,000+ entries) window to the viewport plus overscan
 * so DOM size, theme switches, and scroll frames stay constant at any history scale.
 * Trade-off: native Ctrl+F only searches mounted rows inside windowed views.
 */
const VIRTUALIZE_THRESHOLD = 80;
const OVERSCAN_PX = 1000;

const kindLabels: Record<ChangeKind, string> = { added: 'Added', updated: 'Updated', removed: 'Removed' };
const kindStyles: Record<ChangeKind, string> = {
  added: 'text-positive',
  updated: 'text-accent',
  removed: 'text-negative',
};

const dollarFields = new Set<FieldChange['field']>(['cost', 'costTotal', 'codingCost', 'codingCostTotal', 'inputPrice', 'outputPrice']);
const secondFields = new Set<FieldChange['field']>(['time', 'codingTime']);
// Order each model's rows by reasoning effort.
const effortRank = new Map(
  ['non-reasoning', 'none', 'minimal', 'low', 'medium', 'default', 'high', 'xhigh', 'max', 'persistent'].map((label, index) => [label, index]),
);

let archivePromise: Promise<ChangelogArchive> | null = null;
let loadedArchive: ChangelogArchive | null = null;

function loadChangelogArchive(): Promise<ChangelogArchive> {
  if (loadedArchive) return Promise.resolve(loadedArchive);
  if (!archivePromise) {
    // Use fetch() against the emitted JSON asset so transient network failures can genuinely retry
    // without being poisoned by the browser's ES module error cache.
    archivePromise = fetch(archiveUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`Failed to load change history (${response.status})`);
        return response.json() as Promise<EncodedChangelogArchive>;
      })
      .then((raw) => {
        const decoded = decodeChangelogArchive(raw);
        loadedArchive = decoded;
        return decoded;
      })
      .catch((error) => {
        archivePromise = null;
        throw error;
      });
  }
  return archivePromise;
}

/**
 * `extra` adds digits beyond the default rounding; omit it for the exact value.
 * By default times read as durations like the charts ("24m 13s"), speeds keep one decimal,
 * and other numbers keep four significant figures, or whole numbers from 1,000 up.
 */
function formatValue(value: FieldChange['before'], field: FieldChange['field'], extra?: number) {
  if (value === null) return 'Not available';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value !== 'number') return value;
  if (extra === 0 && secondFields.has(field)) return format(value, 'time');
  if (extra !== undefined && secondFields.has(field)) {
    // Extra digits go on the seconds, so the column keeps one duration format ("5m 32.5s").
    const total = Number(value.toFixed(extra));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = (total - hours * 3600 - minutes * 60).toFixed(extra);
    return [hours && `${hours}h`, (hours || minutes) && `${minutes}m`, `${seconds}s`].filter(Boolean).join(' ');
  }
  // Whole counts stay exact: rounding them saves no width and hides real differences.
  const number = extra === undefined || Number.isInteger(value)
    ? String(value)
    : field === 'speed'
      ? value.toFixed(extra + 1)
      : String(Math.abs(value) >= 1000 && extra === 0 ? Math.round(value) : Number(value.toPrecision(4 + extra)));
  if (dollarFields.has(field)) return `$${number}`;
  if (field === 'speed') return `${number} tok/s`;
  if (secondFields.has(field)) return `${number}s`;
  return number;
}

/** Rounded values fit every column. When rounding hides the change, add digits until it shows, up to four more. */
function formatChange({ field, before, after }: FieldChange) {
  const exact = [formatValue(before, field), formatValue(after, field)] as const;
  for (let extra = 0; extra <= 4; extra++) {
    const rounded = [formatValue(before, field, extra), formatValue(after, field, extra)] as const;
    if (rounded[0] !== rounded[1] || exact[0] === exact[1]) return { rounded, exact };
  }
  return { rounded: exact, exact };
}

/** Group each model's rows together, in first-seen order, then sort them by reasoning effort. */
function orderChanges<Change extends { name: string; effortLabel: string }>(changes: Change[]) {
  if (changes.length <= 1) return changes;
  const firstSeen = new Map<string, number>();
  for (let i = 0; i < changes.length; i++) {
    const name = changes[i]!.name;
    if (!firstSeen.has(name)) firstSeen.set(name, i);
  }
  const rank = (change: Change) => effortRank.get(change.effortLabel.toLowerCase()) ?? -1;
  return changes.toSorted((a, b) => firstSeen.get(a.name)! - firstSeen.get(b.name)! || rank(a) - rank(b));
}

function batchCounts(batch: SummaryChangeBatch): ChangeCounts {
  if (batch.counts) return batch.counts;
  let added = 0;
  let updated = 0;
  let removed = 0;
  for (const change of batch.changes) {
    if (change.kind === 'added') added++;
    else if (change.kind === 'updated') updated++;
    else removed++;
  }
  return { added, updated, removed };
}

function formatSummary(counts: ChangeCounts, filter: Filter): string {
  const parts: string[] = [];
  if ((filter === 'all' || filter === 'added') && counts.added) parts.push(`${counts.added} added`);
  if ((filter === 'all' || filter === 'updated') && counts.updated) parts.push(`${counts.updated} updated`);
  if ((filter === 'all' || filter === 'removed') && counts.removed) parts.push(`${counts.removed} removed`);
  return parts.join(', ');
}

function filterCount(counts: ChangeCounts, filter: Filter): number {
  if (filter === 'all') return counts.added + counts.updated + counts.removed;
  return counts[filter];
}

/** Values show rounded. When that rounds anything, the field name opens a full-width row with the exact pair. */
const FieldRow = memo(function FieldRow({
  fieldKey,
  fieldChange,
  open,
  onToggle,
}: {
  fieldKey: string;
  fieldChange: FieldChange;
  open: boolean;
  onToggle: (key: string) => void;
}) {
  const exactRow = useId();
  const { rounded, exact } = useMemo(() => formatChange(fieldChange), [fieldChange]);
  const expandable = rounded[0] !== exact[0] || rounded[1] !== exact[1];
  const label = fieldLabels[fieldChange.field];
  // Numbers keep their unit on one line on phones; text values such as IDs wrap anywhere instead.
  const wrap = typeof fieldChange.before === 'string' || typeof fieldChange.after === 'string'
    ? '[overflow-wrap:anywhere]' : '[overflow-wrap:break-word] phone:whitespace-nowrap';
  // A dotted underline marks rounded values that open to their exact form.
  const value = (text: string) => expandable ? <span className="underline decoration-line-2 decoration-dotted underline-offset-4">{text}</span> : text;
  const lastSpace = label.lastIndexOf(' ');
  return (
    <>
      {/* The whole row is a click target; the field button gives keyboard and screen reader access. */}
      <tr className={`border-t border-line align-top${expandable ? ' cursor-pointer hover:bg-hover' : ''}`} onClick={expandable ? () => onToggle(fieldKey) : undefined}>
        <th scope="row" className="px-3 py-1.5 font-normal text-fg-2 [overflow-wrap:anywhere] max-[360px]:px-2">
          {expandable ? (
            <button
              aria-expanded={open}
              aria-controls={open ? exactRow : undefined}
              onClick={(event) => { event.stopPropagation(); onToggle(fieldKey); }}
              className="text-left hover:text-fg"
            >
              {/* The chevron rides on the last word, so it never takes width from the value columns.
                  A one-word name may still break inside itself when the column is too narrow. */}
              {label.slice(0, lastSpace + 1)}
              <span className={lastSpace >= 0 ? 'whitespace-nowrap' : undefined}>
                {label.slice(lastSpace + 1)}
                <ChevronDown size={12} aria-hidden="true" className={`ml-0.5 inline align-[-1px]${open ? ' rotate-180' : ''}`} />
              </span>
            </button>
          ) : label}
        </th>
        <td className={`py-1.5 pr-3 text-right text-fg-2 tabular-nums ${wrap} max-[360px]:pr-2`}>{value(rounded[0])}</td>
        <td className={`py-1.5 pr-3 text-right font-[550] tabular-nums ${wrap} max-[360px]:pr-2`}>
          {value(rounded[1])}
        </td>
      </tr>
      {expandable && open && (
        <tr id={exactRow}>
          <td colSpan={3} className="px-3 pb-2 max-[360px]:px-2">
            {/* Each exact value keeps its unit on its own line, with the same before and after labels as the header. */}
            <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 tabular-nums">
              <dt className="text-fg-2">Before</dt>
              <dd className="m-0 text-fg-2 [overflow-wrap:anywhere]">{exact[0]}</dd>
              <dt className="text-fg-2">After</dt>
              <dd className="m-0 font-[550] [overflow-wrap:anywhere]">{exact[1]}</dd>
            </dl>
          </td>
        </tr>
      )}
    </>
  );
});

/** One model's change. Memoized so scroll window updates never re-render unchanged visible rows. */
const ChangeRow = memo(function ChangeRow({
  change,
  filter,
  rowPrefix,
  expanded,
  onToggleField,
}: {
  change: ModelChange;
  filter: Filter;
  rowPrefix: string;
  expanded: ReadonlySet<string>;
  onToggleField: (key: string) => void;
}) {
  const displayName = shortName(change);
  return (
    <article
      className={`grid gap-5 border-t border-line phone:gap-0 ${filter === 'all' ? 'grid-cols-[80px_minmax(0,1fr)] py-3.5 phone:grid-cols-1 phone:py-2.5' : 'grid-cols-1 py-2'}`}
    >
      {/* The filter already names the kind, so only "All changes" repeats it visually. */}
      <span className={filter === 'all' ? `text-[12px] leading-6 font-[600] phone:leading-5 ${kindStyles[change.kind]}` : 'sr-only'}>
        {kindLabels[change.kind]}
      </span>
      <div className="min-w-0">
        <h3 className="text-[14px] font-[550] leading-6">
          {displayName}{' '}
          <span className="ml-1 text-[12px] font-normal text-fg-2">{change.effortLabel.toLowerCase()}</span>
        </h3>
        {change.kind === 'removed' && (
          <p className="mt-0.5 mb-0 text-[12px] text-fg-2">No longer listed on Artificial Analysis</p>
        )}
        {change.fields.length > 0 && (
          <table className="mt-3 w-full table-fixed border-collapse overflow-hidden rounded-md bg-surface text-left text-[12px] leading-5 max-[360px]:text-[11px]">
            <caption className="sr-only">
              Changed values for {displayName}, {change.effortLabel}
            </caption>
            <thead className="text-fg-2">
              <tr>
                <th scope="col" className="w-[30%] px-3 pt-2 pb-1.5 font-normal phone:w-[38%] narrow:w-[28%]">
                  Field
                </th>
                <th scope="col" className="w-[35%] pt-2 pr-3 pb-1.5 text-right font-normal phone:w-[31%] narrow:w-[37%] max-[360px]:pr-2">
                  Before
                </th>
                <th scope="col" className="pt-2 pr-3 pb-1.5 text-right font-normal max-[360px]:pr-2">
                  After
                </th>
              </tr>
            </thead>
            <tbody>
              {change.fields.map((fieldChange) => {
                const key = `${rowPrefix}:${fieldChange.field}`;
                return (
                  <FieldRow
                    key={fieldChange.field}
                    fieldKey={key}
                    fieldChange={fieldChange}
                    open={expanded.has(key)}
                    onToggle={onToggleField}
                  />
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </article>
  );
});

type PreparedBatch = {
  checkedAt: string;
  fetchedAt: string;
  checkedShort: string;
  checkedLong: string;
  fetchedShort: string;
  showSource: boolean;
  counts: ChangeCounts;
  summary: string;
  changes: ModelChange[];
};

type VirtualItem =
  | { type: 'header'; key: string; batch: PreparedBatch; isFirst: boolean; estimatedHeight: number }
  | { type: 'change'; key: string; batchCheckedAt: string; change: ModelChange; filter: Filter; estimatedHeight: number }
  | { type: 'source'; key: string; fetchedAt: string; fetchedShort: string; estimatedHeight: number };

function estimateChangeHeight(change: ModelChange, filter: Filter) {
  const base = filter === 'all' ? 54 : 42;
  const removed = change.kind === 'removed' ? 22 : 0;
  const table = change.fields.length > 0 ? 44 + change.fields.length * 33 : 0;
  return base + removed + table;
}

function findOffsetIndex(offsets: Float64Array, target: number) {
  let low = 0;
  let high = offsets.length - 2;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (offsets[mid + 1]! <= target) low = mid + 1;
    else high = mid;
  }
  return low;
}

function VirtualChangelogList({
  items,
  expanded,
  onToggleField,
}: {
  items: VirtualItem[];
  expanded: ReadonlySet<string>;
  onToggleField: (key: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const measuredWidthRef = useRef(0);
  const heightsRef = useRef<Map<string, number>>(new Map());
  const observerRef = useRef<ResizeObserver | null>(null);
  const nodeMetaRef = useRef<WeakMap<Element, { key: string; index: number }>>(new WeakMap());
  const anchorRef = useRef<{ key: string; top: number } | null>(null);
  const [measureTick, setMeasureTick] = useState(0);
  const [range, setRange] = useState(() => ({ start: 0, end: Math.min(items.length, 40) }));
  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const rangeRef = useRef(range);
  rangeRef.current = range;

  const indexByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < items.length; i++) map.set(items[i]!.key, i);
    return map;
  }, [items]);

  const offsets = useMemo(() => {
    const arr = new Float64Array(items.length + 1);
    const heights = heightsRef.current;
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      arr[i + 1] = arr[i]! + (heights.get(item.key) ?? item.estimatedHeight);
    }
    return arr;
  }, [items, measureTick]);

  const offsetsRef = useRef(offsets);
  offsetsRef.current = offsets;

  // Last anchor read during scrolling, at the pre-resize layout. Width ResizeObserver callbacks fire after the new
  // width is laid out, so reading the anchor there would record already-shifted positions.
  const scrollAnchorRef = useRef<{ key: string; top: number } | null>(null);

  // Returns the first visible in-flow row and its viewport top, or null at the top of the page.
  const readAnchor = useCallback((): { key: string; top: number } | null => {
    const container = containerRef.current;
    if (!container || window.scrollY <= 0) return null;
    for (const el of container.querySelectorAll<HTMLElement>('[data-vkey]:not([data-vfloating="true"])')) {
      const rect = el.getBoundingClientRect();
      if (rect.bottom > 0 && rect.top < window.innerHeight) {
        const key = el.dataset.vkey;
        if (key) return { key, top: rect.top };
      }
    }
    return null;
  }, []);

  // Capture the first visible in-flow row so scroll position stays anchored with 0px drift when overscan mounts/unmounts above.
  const captureAnchor = useCallback(() => {
    anchorRef.current = readAnchor();
  }, [readAnchor]);

  // Compensate scroll position synchronously before paint whenever paddingTop or above-viewport in-flow heights shift the anchor.
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    anchorRef.current = null;
    const container = containerRef.current;
    if (!container || window.scrollY <= 0) return;
    const el = container.querySelector<HTMLElement>(`[data-vkey="${CSS.escape(anchor.key)}"]:not([data-vfloating="true"])`);
    if (!el) return;
    const drift = el.getBoundingClientRect().top - anchor.top;
    if (Math.abs(drift) > 0.5) window.scrollBy(0, drift);
  }, [range.start, offsets]);

  // Keep the pre-resize anchor fresh after any commit that moves rows without a scroll (filter switch, window change).
  useLayoutEffect(() => {
    scrollAnchorRef.current = readAnchor();
  }, [items, range, readAnchor]);

  // Lazily construct the item ResizeObserver so initially mounted ref callbacks observe immediately (never 0/N).
  const getObserver = useCallback(() => {
    if (observerRef.current || typeof ResizeObserver === 'undefined') return observerRef.current;
    const observer = new ResizeObserver((entries) => {
      const container = containerRef.current;
      if (container && Math.abs(container.clientWidth - measuredWidthRef.current) > 1) return;
      let changed = false;
      const currentItems = itemsRef.current;
      for (const entry of entries) {
        const meta = nodeMetaRef.current.get(entry.target);
        if (!meta) continue;
        const height = Math.round(entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height);
        if (height <= 0) continue;
        const previous = heightsRef.current.get(meta.key) ?? currentItems[meta.index]?.estimatedHeight ?? height;
        if (Math.abs(previous - height) > 1) {
          heightsRef.current.set(meta.key, height);
          changed = true;
        }
      }
      if (changed) {
        captureAnchor();
        setMeasureTick((tick) => tick + 1);
      }
    });
    observerRef.current = observer;
    return observer;
  }, [captureAnchor]);

  useEffect(() => {
    return () => {
      observerRef.current?.disconnect();
      observerRef.current = null;
    };
  }, []);

  const updateWindow = useCallback(() => {
    const container = containerRef.current;
    const count = itemsRef.current.length;
    if (!container || count === 0) {
      setRange((prev) => (prev.start === 0 && prev.end === 0 ? prev : { start: 0, end: 0 }));
      return;
    }
    const listTop = container.getBoundingClientRect().top + window.scrollY;
    const relTop = window.scrollY - listTop;
    const viewStart = Math.max(0, relTop - OVERSCAN_PX);
    const viewEnd = Math.max(0, relTop + window.innerHeight + OVERSCAN_PX);
    const currentOffsets = offsetsRef.current;
    const start = findOffsetIndex(currentOffsets, viewStart);
    const end = Math.min(count, findOffsetIndex(currentOffsets, viewEnd) + 1);
    if (start !== rangeRef.current.start) captureAnchor();
    setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, [captureAnchor]);

  // Invalidate cached offscreen heights whenever the list container width changes (e.g. desktop <-> phone resize),
  // re-seed mounted wrappers, and commit before paint.
  // The visible row stays anchored using the anchor recorded at the last scroll, before the width changed.
  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    measuredWidthRef.current = container.clientWidth;
    const widthObserver = new ResizeObserver(() => {
      const nextWidth = container.clientWidth;
      if (nextWidth > 0 && Math.abs(nextWidth - measuredWidthRef.current) > 1) {
        measuredWidthRef.current = nextWidth;
        const anchor = scrollAnchorRef.current;
        anchorRef.current =
          anchor && container.querySelector(`[data-vkey="${CSS.escape(anchor.key)}"]:not([data-vfloating="true"])`)
            ? anchor
            : readAnchor();
        heightsRef.current.clear();
        for (const el of container.querySelectorAll<HTMLElement>('[data-vkey]')) {
          const key = el.dataset.vkey;
          const height = Math.round(el.getBoundingClientRect().height);
          if (key && height > 0) heightsRef.current.set(key, height);
        }
        flushSync(() => setMeasureTick((tick) => tick + 1));
        updateWindow();
        scrollAnchorRef.current = readAnchor();
      }
    });
    widthObserver.observe(container);
    return () => widthObserver.disconnect();
  }, [readAnchor, updateWindow]);

  useEffect(() => {
    updateWindow();
    let raf = 0;
    const onScroll = () => {
      const container = containerRef.current;
      if (container) {
        // A resize can emit scroll before ResizeObserver. Keep the pre-resize anchor until remeasurement.
        if (Math.abs(container.clientWidth - measuredWidthRef.current) > 1) return;
        const listTop = container.getBoundingClientRect().top + window.scrollY;
        const relTop = window.scrollY - listTop;
        const { start, end } = rangeRef.current;
        const currentOffsets = offsetsRef.current;
        const winTop = currentOffsets[start] ?? 0;
        const winBottom = currentOffsets[end] ?? 0;
        // Jumps that expose any unmounted space (programmatic, scrollbar thumb, PageDown past overscan) commit
        // synchronously before paint so no blank frame flashes.
        const count = itemsRef.current.length;
        if ((start > 0 && relTop < winTop) || (end < count && relTop + window.innerHeight > winBottom)) {
          if (raf) {
            cancelAnimationFrame(raf);
            raf = 0;
          }
          flushSync(() => updateWindow());
          scrollAnchorRef.current = readAnchor();
          return;
        }
      }
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (container && Math.abs(container.clientWidth - measuredWidthRef.current) > 1) return;
        updateWindow();
        scrollAnchorRef.current = readAnchor();
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [updateWindow, readAnchor, items]);

  const attachItemRef = useCallback(
    (key: string, index: number, node: HTMLDivElement | null) => {
      if (!node) return;
      const observer = getObserver();
      nodeMetaRef.current.set(node, { key, index });
      observer?.observe(node);
      return () => {
        observer?.unobserve(node);
      };
    },
    [getObserver],
  );

  // Preserve keyboard focus across scroll and expand the window ahead of Tab / Shift+Tab so focus never jumps to the footer.
  const handleFocusCapture = useCallback(
    (event: React.FocusEvent<HTMLDivElement>) => {
      const wrapper = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-vkey]') : null;
      const key = wrapper?.dataset.vkey ?? null;
      setFocusedKey(key);
      if (!key) return;
      const idx = indexByKey.get(key);
      if (idx === undefined) return;
      const count = itemsRef.current.length;
      setRange((prev) => {
        let nextStart = prev.start;
        let nextEnd = prev.end;
        if (idx >= prev.end - 4 && prev.end < count) nextEnd = Math.min(count, idx + 20);
        if (idx <= prev.start + 3 && prev.start > 0) nextStart = Math.max(0, idx - 20);
        return nextStart === prev.start && nextEnd === prev.end ? prev : { start: nextStart, end: nextEnd };
      });
    },
    [indexByKey],
  );

  const handleBlurCapture = useCallback((event: React.FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget;
    if (!(next instanceof Node) || !containerRef.current?.contains(next)) {
      setFocusedKey(null);
    }
  }, []);

  // When a user scrolls far away from a focused row and presses Tab/Shift+Tab at that row's boundary,
  // mount its chronological neighbors and advance focus to the true next/previous control instead of skipping ahead.
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      const container = containerRef.current;
      if (!(target instanceof HTMLElement) || !container) return;
      const wrapper = target.closest<HTMLElement>('[data-vkey]');
      const key = wrapper?.dataset.vkey;
      if (!wrapper || !key) return;
      const idx = indexByKey.get(key);
      if (idx === undefined) return;
      const { start: winStart, end: winEnd } = rangeRef.current;
      // Only intervene when the focused row is currently outside the mounted viewport window.
      if (idx >= winStart && idx < winEnd) return;

      const focusables = [...wrapper.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')];
      const pos = focusables.indexOf(target);
      const leavingForward = !event.shiftKey && pos === focusables.length - 1;
      const leavingBackward = event.shiftKey && pos === 0;
      if (!leavingForward && !leavingBackward) return;

      const step = leavingForward ? 1 : -1;
      const list = itemsRef.current;
      // Find the next/previous chronological item that can contain focusable controls (a change with fields).
      let neighborIdx = idx + step;
      while (neighborIdx >= 0 && neighborIdx < list.length) {
        const candidate = list[neighborIdx]!;
        if (candidate.type === 'change' && candidate.change.fields.length > 0) break;
        neighborIdx += step;
      }
      if (neighborIdx < 0 || neighborIdx >= list.length) return;

      event.preventDefault();
      const nextStart = Math.max(0, Math.min(idx, neighborIdx) - 10);
      const nextEnd = Math.min(list.length, Math.max(idx, neighborIdx) + 20);
      flushSync(() => setRange({ start: nextStart, end: nextEnd }));

      // Locate the first/last focusable element in the chronological neighbor, scanning forward/backward if fields weren't expandable.
      for (let cursor = neighborIdx; cursor >= nextStart && cursor < nextEnd; cursor += step) {
        const candidateKey = list[cursor]!.key;
        const candidateEl = container.querySelector<HTMLElement>(`[data-vkey="${CSS.escape(candidateKey)}"]`);
        if (!candidateEl) continue;
        const controls = [...candidateEl.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')];
        if (controls.length > 0) {
          const nextControl = leavingForward ? controls[0]! : controls.at(-1)!;
          nextControl.scrollIntoView({ block: 'center', behavior: 'instant' });
          nextControl.focus({ preventScroll: true });
          return;
        }
      }
    },
    [indexByKey],
  );

  const start = Math.min(range.start, items.length);
  const end = Math.min(range.end, items.length);
  const topHeight = offsets[start] ?? 0;
  const totalHeight = offsets[items.length] ?? 0;
  const bottomHeight = Math.max(0, totalHeight - (offsets[end] ?? totalHeight));

  const focusedIdx = focusedKey !== null ? indexByKey.get(focusedKey) : undefined;
  // Single flat array in strict ascending order so React never unmounts a focused item when scrolling past it.
  // In-window items render in normal CSS flow (making row overlap mathematically impossible at any width or scroll depth);
  // An out-of-window focused row stays mounted at the corresponding edge of that flow.
  const renderedIndices: number[] = [];
  if (focusedIdx !== undefined && focusedIdx < start) renderedIndices.push(focusedIdx);
  for (let i = start; i < end; i++) renderedIndices.push(i);
  if (focusedIdx !== undefined && focusedIdx >= end && focusedIdx < items.length) renderedIndices.push(focusedIdx);

  return (
    <div
      ref={containerRef}
      className="relative"
      style={{ paddingTop: topHeight, paddingBottom: bottomHeight }}
      role="feed"
      aria-label="Model changes"
      onFocusCapture={handleFocusCapture}
      onBlurCapture={handleBlurCapture}
      onKeyDown={handleKeyDown}
    >
      {renderedIndices.map((idx) => {
        const item = items[idx]!;
        // An absolute row with no top inset starts at its normal flow position. Apply only the
        // estimated gap to the window edge, so reflowing in-window rows cannot overlap it.
        let floatingShift: string | undefined;
        if (idx < start) floatingShift = `calc(-100% - ${topHeight - offsets[idx + 1]!}px)`;
        if (idx >= end) floatingShift = `${offsets[idx]! - offsets[end]!}px`;
        return (
          <ItemWrapper
            key={item.key}
            itemKey={item.key}
            index={idx}
            attach={attachItemRef}
            floatingShift={floatingShift}
          >
            {item.type === 'header' ? (
              <h2 className="pt-9 pb-3 flex flex-wrap items-baseline gap-x-3 text-[15px] font-[600] tracking-[-0.2px]">
                <time dateTime={item.batch.checkedAt}>{item.batch.checkedShort}</time>{' '}
                <span className="text-[13px] font-normal tracking-normal text-fg-2">{item.batch.summary}</span>
              </h2>
            ) : item.type === 'change' ? (
              <ChangeRow
                change={item.change}
                filter={item.filter}
                rowPrefix={`${item.batchCheckedAt}:${item.change.id}`}
                expanded={expanded}
                onToggleField={onToggleField}
              />
            ) : (
              <p className="pt-2 pb-0 m-0 text-[12px] leading-5 text-fg-3">
                Source snapshot {item.fetchedShort}
              </p>
            )}
          </ItemWrapper>
        );
      })}
    </div>
  );
}

const ItemWrapper = memo(function ItemWrapper({
  itemKey,
  index,
  attach,
  floatingShift,
  children,
}: {
  itemKey: string;
  index: number;
  attach: (key: string, index: number, node: HTMLDivElement | null) => (() => void) | void;
  floatingShift?: string;
  children: React.ReactNode;
}) {
  const ref = useCallback((node: HTMLDivElement | null) => attach(itemKey, index, node), [attach, itemKey, index]);
  return (
    <div
      ref={ref}
      data-vkey={itemKey}
      data-vfloating={floatingShift !== undefined ? 'true' : undefined}
      style={floatingShift !== undefined ? { position: 'absolute', left: 0, right: 0, transform: `translateY(${floatingShift})` } : undefined}
    >
      {children}
    </div>
  );
});

export function Changelog({ history = bundledHistory }: { history?: SummaryChangeHistory }) {
  // Each snapshot updates hundreds of speed readings, so new models would sink below them under All changes.
  const [filter, setFilter] = useState<Filter>('added');
  const [displayFilter, setDisplayFilter] = useState<Filter>('added');
  const [, startTransition] = useTransition();
  const [archive, setArchive] = useState<ChangelogArchive | null>(() => (history.archiveSplit ? loadedArchive : null));
  const [archiveError, setArchiveError] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const hydrated = useHydrated();
  usePage('Atlas · Changelog');

  const needsArchive = Boolean(history.archiveSplit && (displayFilter === 'all' || displayFilter === 'updated'));

  useEffect(() => {
    if (!history.archiveSplit || archive) return;
    if (filter !== 'all' && filter !== 'updated') return;
    let active = true;
    setArchiveError(false);
    void loadChangelogArchive().then(
      (data) => {
        if (active) startTransition(() => setArchive(data));
      },
      () => {
        if (active) setArchiveError(true);
      },
    );
    return () => { active = false; };
  }, [history.archiveSplit, archive, filter, retryToken]);

  // Cache formatted batch metadata once per history object.
  const batchMeta = useMemo(
    () =>
      history.updates.map((batch) => {
        const checkedLong = formatUtcDateTime(batch.checkedAt);
        const fetchedLong = formatUtcDateTime(batch.fetchedAt);
        return {
          batch,
          counts: batchCounts(batch),
          checkedShort: formatUtcDateTime(batch.checkedAt, 'short'),
          checkedLong,
          fetchedShort: formatUtcDateTime(batch.fetchedAt, 'short'),
          showSource: fetchedLong !== checkedLong,
        };
      }),
    [history],
  );

  // Cache ordered batches per filter so switching filters back and forth is O(1).
  const filterCache = useMemo(() => new Map<Filter, PreparedBatch[]>(), [batchMeta, archive]);

  const updates = useMemo(() => {
    const cached = filterCache.get(displayFilter);
    if (cached) return cached;
    const result: PreparedBatch[] = [];
    for (const meta of batchMeta) {
      const { batch, counts } = meta;
      if (filterCount(counts, displayFilter) === 0) continue;
      let raw: ModelChange[];
      if (displayFilter === 'added' || displayFilter === 'removed') {
        raw = batch.changes.filter((change) => change.kind === displayFilter);
      } else if (displayFilter === 'updated') {
        raw = history.archiveSplit
          ? (archive?.[batch.checkedAt] ?? [])
          : batch.changes.filter((change) => change.kind === 'updated');
      } else {
        raw = history.archiveSplit
          ? (archive ? [...batch.changes, ...(archive[batch.checkedAt] ?? [])] : batch.changes)
          : batch.changes;
      }
      if (raw.length === 0) continue;
      result.push({
        checkedAt: batch.checkedAt,
        fetchedAt: batch.fetchedAt,
        checkedShort: meta.checkedShort,
        checkedLong: meta.checkedLong,
        fetchedShort: meta.fetchedShort,
        showSource: meta.showSource,
        counts,
        summary: formatSummary(counts, displayFilter),
        changes: orderChanges(raw),
      });
    }
    if (!needsArchive || archive) filterCache.set(displayFilter, result);
    return result;
  }, [batchMeta, archive, displayFilter, filterCache, history.archiveSplit, needsArchive]);

  const changeCount = useMemo(
    () => batchMeta.reduce((total, meta) => total + filterCount(meta.counts, filter), 0),
    [batchMeta, filter],
  );
  // Derive virtualization strictly from displayFilter (matching `updates`) so urgent filter clicks never un-virtualize 11k rows.
  const displayChangeCount = useMemo(
    () => batchMeta.reduce((total, meta) => total + filterCount(meta.counts, displayFilter), 0),
    [batchMeta, displayFilter],
  );

  // Window only the large archive filters; Added and Removed always mount whole for native Ctrl+F.
  const isArchiveFilter = displayFilter === 'all' || displayFilter === 'updated';
  const virtualize = hydrated && isArchiveFilter && displayChangeCount > VIRTUALIZE_THRESHOLD;

  const items = useMemo<VirtualItem[]>(() => {
    if (!virtualize) return [];
    const flat: VirtualItem[] = [];
    for (let i = 0; i < updates.length; i++) {
      const batch = updates[i]!;
      flat.push({
        type: 'header',
        key: `h:${displayFilter}:${batch.checkedAt}`,
        batch,
        isFirst: i === 0,
        estimatedHeight: i === 0 ? 64 : 72,
      });
      for (const change of batch.changes) {
        flat.push({
          type: 'change',
          key: `c:${displayFilter}:${batch.checkedAt}:${change.id}`,
          batchCheckedAt: batch.checkedAt,
          change,
          filter: displayFilter,
          estimatedHeight: estimateChangeHeight(change, displayFilter),
        });
      }
      if (batch.showSource) {
        flat.push({
          type: 'source',
          key: `s:${displayFilter}:${batch.checkedAt}`,
          fetchedAt: batch.fetchedAt,
          fetchedShort: batch.fetchedShort,
          estimatedHeight: 28,
        });
      }
    }
    return flat;
  }, [virtualize, updates, displayFilter]);

  const toggleField = useCallback((key: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const preloadArchive = useCallback(() => {
    if (history.archiveSplit && !loadedArchive) void loadChangelogArchive().catch(() => {});
  }, [history.archiveSplit]);

  const latest = batchMeta[0];
  const loadingArchive = needsArchive && !archive && !archiveError;

  return (
    <div className="min-h-dvh select-text">
      <a
        href="#changelog-workspace"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-40 focus:rounded-md focus:bg-panel focus:p-3"
      >
        Skip to changelog
      </a>
      <SiteHeader current="changelog" />
      <main
        id="changelog-workspace"
        tabIndex={-1}
        className="mx-4 mt-6 max-w-[1000px] rounded-[14px] bg-panel px-8 pt-8 pb-8 [outline:none] min-[1032px]:mx-auto phone:px-4 phone:pt-6 phone:pb-6 phone:mx-0 phone:mt-0 phone:rounded-none"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-2">
          <h1 className="display m-0 text-[30px] leading-[1.1] phone:text-[24px]">Model changes</h1>
          <span className="text-[12px] text-fg-2">
            {latest
              ? `Data checked ${latest.checkedShort}`
              : `Baseline snapshot ${formatUtcDate(history.baselineFetchedAt)}`}
          </span>
        </div>
        <div
          role="group"
          aria-label="Filter model changes"
          className={`${segments} mt-5 w-fit phone:w-auto max-[360px]:grid! max-[360px]:grid-cols-2`}
        >
          {filters.map(({ id, label }) => {
            const usesArchive = id === 'all' || id === 'updated';
            return (
              <button
                key={id}
                onPointerEnter={usesArchive ? preloadArchive : undefined}
                onFocus={usesArchive ? preloadArchive : undefined}
                onClick={() => {
                  setFilter(id);
                  if (usesArchive) {
                    setArchiveError(false);
                    preloadArchive();
                  }
                  startTransition(() => setDisplayFilter(id));
                }}
                aria-pressed={filter === id}
                className={segment}
              >
                {label}
              </button>
            );
          })}
        </div>
        <div aria-live="polite" aria-atomic="true" className="sr-only">
          {changeCount} {changeCount === 1 ? 'change' : 'changes'} shown
        </div>
        {needsArchive && archiveError ? (
          <div className="my-10 flex flex-wrap items-center gap-3 text-[14px] text-fg-2" role="alert">
            <span>Could not load the full change history.</span>
            <button
              type="button"
              className="rounded-md border border-line-2 px-3 py-1.5 text-[13px] font-[550] text-fg hover:border-accent hover:text-accent"
              onClick={() => {
                setArchiveError(false);
                setRetryToken((token) => token + 1);
              }}
            >
              Retry
            </button>
          </div>
        ) : loadingArchive ? (
          <p className="my-10 max-w-[65ch] text-[14px] leading-7 text-fg-2" role="status">
            Loading full change history…
          </p>
        ) : !updates.length ? (
          <p className="my-10 max-w-[65ch] text-[14px] leading-7 text-fg-2">
            {history.updates.length
              ? 'No changes match this filter. Choose another filter or All changes.'
              : `No changes recorded yet. History starts with the ${formatUtcDate(history.baselineFetchedAt)} snapshot. Entries appear after the next data update.`}
          </p>
        ) : virtualize ? (
          <VirtualChangelogList items={items} expanded={expanded} onToggleField={toggleField} />
        ) : (
          updates.map((batch) => (
            <section
              key={batch.checkedAt}
              className="mt-9"
              aria-label={`Changes checked ${batch.checkedLong}`}
            >
              <h2 className="mb-3 flex flex-wrap items-baseline gap-x-3 text-[15px] font-[600] tracking-[-0.2px]">
                <time dateTime={batch.checkedAt}>{batch.checkedShort}</time>{' '}
                <span className="text-[13px] font-normal tracking-normal text-fg-2">{batch.summary}</span>
              </h2>
              {batch.changes.map((change) => (
                <ChangeRow
                  key={change.id}
                  change={change}
                  filter={displayFilter}
                  rowPrefix={`${batch.checkedAt}:${change.id}`}
                  expanded={expanded}
                  onToggleField={toggleField}
                />
              ))}
              {batch.showSource && (
                <p className="mt-2 mb-0 text-[12px] leading-5 text-fg-3">
                  Source snapshot {batch.fetchedShort}
                </p>
              )}
            </section>
          ))
        )}
      </main>
      <footer className="phone:border-t phone:border-line mx-4 phone:mx-0 phone:px-4 max-w-[1000px] py-3 text-[12px] leading-5 text-fg-3 min-[1032px]:mx-auto phone:pt-5 phone:pb-[calc(20px+env(safe-area-inset-bottom))]">
        Data from{' '}
        <a href={history.source} target="_blank" rel="noreferrer" className="underline-offset-4 hover:text-accent hover:underline">
          Artificial Analysis
        </a>
        . Lists changes between published snapshots.
      </footer>
    </div>
  );
}
