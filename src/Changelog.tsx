import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { flushSync, memo } from './preact-lite';
import { ChevronDown, Search } from './Icons';
import bundledHistory from 'virtual:changelog';
import archiveUrl from 'virtual:changelog-archive-url';
import {
  countChanges,
  decodeChangelogArchive,
  fieldLabels,
  isEpsilonChange,
  isTimingField,
  type ChangeKind,
  type ChangelogArchive,
  type EncodedChangelogArchive,
  type FieldChange,
  type ModelChange,
  type SummaryChangeHistory,
} from './data/changelog';
import { formatUtcDate, formatUtcDateTime } from './formatDate';
import { SiteHeader } from './SiteHeader';
import { usePage } from './usePage';
import { useHydrated } from './useHydrated';
import { format, shortName } from './formatModel';
import './changelog.css';

const filters = [
  { id: 'all', label: 'All' },
  { id: 'added', label: 'Added' },
  { id: 'updated', label: 'Updated' },
  { id: 'removed', label: 'Removed' },
] as const;
type Filter = (typeof filters)[number]['id'];

/**
 * Added and Removed stay small enough to mount whole (preserving native Ctrl+F across every row).
 * Large archive filters (All / Updated) window to the viewport plus overscan
 * so DOM size, theme switches, and scroll frames stay constant at any history scale.
 */
const VIRTUALIZE_THRESHOLD = 80;
const OVERSCAN_PX = 1000;
const BULK_MIGRATION_THRESHOLD = 40;

const kindLabels: Record<ChangeKind, string> = { added: 'Added', updated: 'Updated', removed: 'Removed' };

const dollarFields = new Set<FieldChange['field']>(['cost', 'costTotal', 'codingCost', 'codingCostTotal', 'inputPrice', 'outputPrice']);
const perMillionFields = new Set<FieldChange['field']>(['inputPrice', 'outputPrice']);
const secondFields = new Set<FieldChange['field']>(['time', 'codingTime']);
const scoreFields = new Set<FieldChange['field']>(['intelligence', 'omniscience', 'terminalBench40', 'frontierCode20']);
const higherIsBetterFields = new Set<FieldChange['field']>([...scoreFields, 'speed', 'context']);
const lowerIsBetterFields = new Set<FieldChange['field']>([...dollarFields, ...secondFields, 'tokens', 'tokensTotal', 'codingTokens', 'codingTokensTotal']);

// Order each model's rows by reasoning effort.
const effortRank = new Map(
  ['non-reasoning', 'none', 'minimal', 'low', 'medium', 'default', 'high', 'xhigh', 'max', 'persistent'].map((label, index) => [label, index]),
);

const compactCount = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const totalDollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const wholeCount = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
const preciseCount = new Intl.NumberFormat('en', { maximumFractionDigits: 16 });
const formatCount = (n: number) => (n >= 10000 ? compactCount.format(n) : wholeCount.format(n));

const batchDaySameYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const batchDayWithYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const batchTimeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });

function splitUtcDateTime(iso: string, currentYear: string) {
  const date = new Date(iso);
  return {
    datePart: (iso.slice(0, 4) === currentYear ? batchDaySameYear : batchDayWithYear).format(date),
    timePart: `${batchTimeFmt.format(date)} UTC`,
  };
}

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
function formatRawNumber(value: number, field: FieldChange['field'], extra?: number): string {
  if (extra === 0 && secondFields.has(field)) return format(value, 'time');
  if (extra !== undefined && secondFields.has(field)) {
    const total = Number(value.toFixed(extra));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = (total - hours * 3600 - minutes * 60).toFixed(extra);
    return [hours && `${hours}h`, (hours || minutes) && `${minutes}m`, `${seconds}s`].filter(Boolean).join(' ');
  }
  if (field === 'costTotal' || field === 'codingCostTotal') {
    if (extra === 0 || Number(value.toFixed(2)) === value) return totalDollars.format(value);
  }
  if (Math.abs(value) >= 1000 && field !== 'speed' && !secondFields.has(field)) {
    const rounded = extra === undefined ? value : Number(value.toFixed(extra));
    return (dollarFields.has(field) ? '$' : '') + preciseCount.format(rounded);
  }
  const number = extra === undefined || Number.isInteger(value)
    ? String(value)
    : field === 'speed'
      ? value.toFixed(extra + 1)
      : String(Number(value.toPrecision(4 + extra)));
  if (dollarFields.has(field)) return `$${number}`;
  if (secondFields.has(field)) return `${number}s`;
  return number;
}

function fieldUnitSuffix(field: FieldChange['field']): string {
  if (field === 'speed') return 'tok/s';
  if (perMillionFields.has(field)) return '/ 1M';
  return '';
}

function formatValue(value: FieldChange['before'], field: FieldChange['field'], extra?: number) {
  if (value === null) return 'Not available';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value !== 'number') return value;
  return formatRawNumber(value, field, extra);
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

type DeltaDisplay = { text: string; tone: 'pos' | 'neg' | 'flat' };

function formatDelta({ field, before, after }: FieldChange): DeltaDisplay | null {
  if (typeof before !== 'number' || typeof after !== 'number' || !Number.isFinite(before) || !Number.isFinite(after)) {
    return null;
  }
  const diff = after - before;
  if (diff === 0) return null;

  const abs = Math.abs(diff);
  const sign = diff > 0 ? '+' : '−';
  const pct = before === 0 ? null : Math.abs(diff / before) * 100;
  const improved = higherIsBetterFields.has(field) ? diff > 0 : lowerIsBetterFields.has(field) ? diff < 0 : null;
  const small = scoreFields.has(field) ? abs < 0.1 : pct !== null && pct < 1;
  const tone = improved === null || small ? 'flat' : improved ? 'pos' : 'neg';

  if (scoreFields.has(field)) {
    const points = abs >= 10 ? abs.toFixed(1) : Number(abs.toFixed(2));
    return { text: abs < 0.005 ? '<0.01' : `${sign}${points}`, tone };
  }
  if (secondFields.has(field)) {
    const duration = abs < 1 ? `${abs.toFixed(1)}s` : format(abs, 'time');
    return { text: abs < 0.05 ? '<0.1s' : `${sign}${duration}`, tone };
  }
  if (pct === null || !Number.isFinite(pct)) return null;
  const percent = pct >= 10 ? Math.round(pct) : pct.toFixed(1);
  return { text: pct < 0.05 ? '<0.1%' : `${sign}${percent}%`, tone };
}

/** Order rows within a batch: Added -> Removed -> Updated, grouping each model by first-seen order then effort. */
function orderChanges<Change extends { name: string; effortLabel: string; kind: ChangeKind }>(changes: Change[]) {
  if (changes.length <= 1) return changes;
  const kindOrder: Record<ChangeKind, number> = { added: 0, removed: 1, updated: 2 };
  const firstSeen = new Map<string, number>();
  for (let i = 0; i < changes.length; i++) {
    const key = `${changes[i]!.kind}:${changes[i]!.name}`;
    if (!firstSeen.has(key)) firstSeen.set(key, i);
  }
  const rank = (change: Change) => effortRank.get(change.effortLabel.toLowerCase()) ?? -1;
  return changes.toSorted(
    (a, b) =>
      kindOrder[a.kind] - kindOrder[b.kind] ||
      firstSeen.get(`${a.kind}:${a.name}`)! - firstSeen.get(`${b.kind}:${b.name}`)! ||
      rank(a) - rank(b),
  );
}

type GroupedChange = ModelChange & { efforts?: string[] };

type BulkMigrationEntry = {
  type: 'bulk';
  key: string;
  field: FieldChange['field'];
  direction: 'added' | 'cleared';
  changes: ModelChange[];
};

type BatchRowEntry =
  | BulkMigrationEntry
  | { type: 'change'; key: string; change: GroupedChange };

/** Collapse effort variants with identical visible changes and summarize large single-field migrations. */
function buildBatchEntries(
  checkedAt: string,
  ordered: ModelChange[],
  allowBulkCollapse: boolean,
): BatchRowEntry[] {
  const entries: BatchRowEntry[] = [];
  const bulkBuckets = new Map<string, { field: FieldChange['field']; direction: 'added' | 'cleared'; list: ModelChange[] }>();

  if (allowBulkCollapse) {
    for (const change of ordered) {
      if (change.kind !== 'updated' || change.fields.length !== 1) continue;
      const f = change.fields[0]!;
      const direction = f.before === null && f.after !== null ? 'added' : f.before !== null && f.after === null ? 'cleared' : null;
      if (!direction) continue;
      const bKey = `${f.field}:${direction}`;
      const bucket = bulkBuckets.get(bKey);
      if (bucket) bucket.list.push(change);
      else bulkBuckets.set(bKey, { field: f.field, direction, list: [change] });
    }
  }

  const bulkIds = new Set<string>();
  const qualifyingBulks: BulkMigrationEntry[] = [];
  for (const [bKey, bucket] of bulkBuckets) {
    if (bucket.list.length >= BULK_MIGRATION_THRESHOLD) {
      for (const c of bucket.list) bulkIds.add(c.id);
      qualifyingBulks.push({
        type: 'bulk',
        key: `bulk:${checkedAt}:${bKey}`,
        field: bucket.field,
        direction: bucket.direction,
        changes: bucket.list,
      });
    }
  }

  // Keep the first row's identity for expansion. Match the displayed fields after timing is filtered.
  let previous: GroupedChange | undefined;
  let insertedBulks = false;
  for (const change of ordered) {
    if (change.kind === 'updated' && !insertedBulks) {
      entries.push(...qualifyingBulks);
      insertedBulks = true;
    }
    if (change.kind === 'updated' && bulkIds.has(change.id)) continue;
    if (
      previous && previous.kind === change.kind && previous.name === change.name &&
      previous.fields.length === change.fields.length &&
      previous.fields.every(({ field, before, after }, i) => {
        const next = change.fields[i]!;
        return field === next.field && before === next.before && after === next.after;
      })
    ) {
      previous.efforts ??= [previous.effortLabel];
      previous.efforts.push(change.effortLabel);
      continue;
    }
    previous = { ...change };
    entries.push({ type: 'change', key: `chg:${checkedAt}:${change.id}`, change: previous });
  }
  return entries;
}

/** Single field diff row: compact `before -> after` + directional delta, with in-place exact reveal. */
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
  const { rounded, exact } = useMemo(() => formatChange(fieldChange), [fieldChange]);
  const delta = useMemo(() => formatDelta(fieldChange), [fieldChange]);
  const expandable = rounded[0] !== exact[0] || rounded[1] !== exact[1];
  const label = fieldLabels[fieldChange.field];
  const unit = fieldUnitSuffix(fieldChange.field);
  const shown = open ? exact : rounded;
  const afterClass = fieldChange.field === 'deprecated' && typeof fieldChange.after === 'boolean'
    ? fieldChange.after ? 'cl-delta-neg' : 'cl-delta-pos'
    : 'cl-val-after';
  const isString = typeof fieldChange.before === 'string' || typeof fieldChange.after === 'string';
  const isNullToValue = fieldChange.before === null && fieldChange.after !== null;
  const isValueToNull = fieldChange.before !== null && fieldChange.after === null;

  return (
    <tr
      className={`cl-field-row${expandable ? ' cl-field-expandable' : ''}${open ? ' cl-field-open' : ''}`}
      onClick={expandable ? () => onToggle(fieldKey) : undefined}
    >
      <th scope="row" className="cl-field-label">
        {expandable ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={(event) => {
              event.stopPropagation();
              onToggle(fieldKey);
            }}
            className="cl-field-btn"
          >
            <span>{label}</span>
            <ChevronDown size={12} aria-hidden="true" className="cl-field-chev" />
          </button>
        ) : (
          label
        )}
      </th>
      <td className={`cl-field-vals${isString || open ? ' cl-field-vals-wrap' : ''}`}>
        {isNullToValue ? (
          <>
            <span className="cl-val-new">New</span>
            <span className="cl-val-after">{shown[1]}</span>
            {unit && <span className="cl-val-unit">{unit}</span>}
          </>
        ) : isValueToNull ? (
          <>
            <span className="cl-val-before">{shown[0]}</span>
            {unit && <span className="cl-val-unit">{unit}</span>}
            <span className="cl-val-arrow" aria-hidden="true">→</span>
            <span className="cl-val-muted">Not reported</span>
          </>
        ) : (
          <>
            <span className="cl-val-before">{shown[0]}</span>
            <span className="cl-val-arrow" aria-hidden="true">→</span>
            <span className={afterClass}>{shown[1]}</span>
            {unit && typeof fieldChange.after === 'number' && <span className="cl-val-unit">{unit}</span>}
          </>
        )}
      </td>
      <td className={`cl-field-delta${delta ? ` cl-delta-${delta.tone}` : ''}`}>
        {delta ? delta.text : ''}
      </td>
    </tr>
  );
});

/** Collapsible summary row for bulk schema/benchmark rollouts (e.g. 579 models gaining Omniscience). */
const BulkMigrationRow = memo(function BulkMigrationRow({
  entry,
  open,
  onToggle,
}: {
  entry: BulkMigrationEntry;
  open: boolean;
  onToggle: (key: string) => void;
}) {
  const label = fieldLabels[entry.field];
  const verb = entry.direction === 'added' ? 'added for' : 'cleared for';
  return (
    <div className="cl-row cl-row-compact">
      <button type="button" className="cl-bulk" aria-expanded={open} onClick={() => onToggle(entry.key)}>
        <span>
          <b>{label}</b> {verb} <b>{wholeCount.format(new Set(entry.changes.map((change) => change.name)).size)} models</b>
        </span>
        <span className="cl-bulk-action">
          {open ? 'Hide' : 'Show'}
          <ChevronDown size={13} aria-hidden="true" className={open ? 'rotate-180' : undefined} />
        </span>
      </button>
    </div>
  );
});

/** One model's change with field diffs. Memoized so scroll window updates never re-render unchanged visible rows. */
const ChangeRow = memo(function ChangeRow({
  change,
  showKind,
  rowPrefix,
  expanded,
  onToggleField,
}: {
  change: GroupedChange;
  showKind: boolean;
  rowPrefix: string;
  expanded: ReadonlySet<string>;
  onToggleField: (key: string) => void;
}) {
  const displayName = shortName(change);
  const compact = change.fields.length === 0;
  const efforts = change.efforts ?? [change.effortLabel];
  return (
    <article className={compact ? 'cl-row cl-row-compact' : 'cl-row'}>
      <div className="cl-row-hd">
        {showKind ? (
          <span className={`cl-kind cl-kind-${change.kind}`}>{kindLabels[change.kind]}</span>
        ) : change.kind !== 'updated' && (
          <span className={`cl-dot cl-dot-${change.kind}`} aria-hidden="true" />
        )}
        <div className="cl-model">
          <h3 className="cl-model-name">{displayName}</h3>
          <span className="cl-efforts">{efforts.join(', ').toLowerCase()}</span>
        </div>
      </div>
      {change.kind === 'removed' && (
        <p className="cl-removed-note">No longer listed on Artificial Analysis</p>
      )}
      {change.fields.length > 0 && (
        <table className="cl-table">
          <caption className="sr-only">
            Changed values for {displayName}, {efforts.join(', ')}
          </caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">Field</th>
              <th scope="col">Before and after</th>
              <th scope="col">Change</th>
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
    </article>
  );
});

type BatchSummaryParts = {
  added: number;
  removed: number;
  updated: number;
  hiddenTiming: number;
};

type PreparedBatch = {
  checkedAt: string;
  fetchedAt: string;
  datePart: string;
  timePart: string;
  checkedShort: string;
  checkedLong: string;
  fetchedShort: string;
  showSource: boolean;
  summaryParts: BatchSummaryParts;
  entries: BatchRowEntry[];
};

const BatchHeader = memo(function BatchHeader({ batch, isFirst }: { batch: PreparedBatch; isFirst: boolean }) {
  const { added, removed, updated, hiddenTiming } = batch.summaryParts;
  return (
    <h2 className={`cl-batch-hd${isFirst ? ' cl-batch-hd-first' : ''}`}>
      <span className="cl-batch-when">
        <time dateTime={batch.checkedAt} title={batch.checkedShort} className="cl-batch-date">
          {batch.datePart}
        </time>
        <span className="cl-batch-time">{batch.timePart}</span>
      </span>
      <span className="cl-batch-summary">
        {added > 0 && <span className="cl-sum-added">+{wholeCount.format(added)} added</span>}
        {removed > 0 && <span className="cl-sum-removed">−{wholeCount.format(removed)} removed</span>}
        {updated > 0 && <span className="cl-sum-updated">{wholeCount.format(updated)} updated</span>}
        {hiddenTiming > 0 && <span>{wholeCount.format(hiddenTiming)} hidden</span>}
      </span>
    </h2>
  );
});

type VirtualItem =
  | { type: 'header'; key: string; batch: PreparedBatch; isFirst: boolean; estimatedHeight: number }
  | { type: 'bulk'; key: string; entry: BulkMigrationEntry; open: boolean; estimatedHeight: number }
  | { type: 'change'; key: string; batchCheckedAt: string; change: GroupedChange; showKind: boolean; estimatedHeight: number }
  | { type: 'source'; key: string; fetchedAt: string; fetchedShort: string; estimatedHeight: number };

function estimateChangeHeight(change: ModelChange) {
  const base = 46;
  const removed = change.kind === 'removed' ? 20 : 0;
  const table = change.fields.length > 0 ? 10 + change.fields.length * 34 : 0;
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
  onToggleBulk,
}: {
  items: VirtualItem[];
  expanded: ReadonlySet<string>;
  onToggleField: (key: string) => void;
  onToggleBulk: (key: string) => void;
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
      // Find the next/previous chronological item that can contain focusable controls (a change with fields or a bulk summary).
      let neighborIdx = idx + step;
      while (neighborIdx >= 0 && neighborIdx < list.length) {
        const candidate = list[neighborIdx]!;
        if ((candidate.type === 'change' && candidate.change.fields.length > 0) || candidate.type === 'bulk') break;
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
              <BatchHeader batch={item.batch} isFirst={item.isFirst} />
            ) : item.type === 'bulk' ? (
              <BulkMigrationRow entry={item.entry} open={item.open} onToggle={onToggleBulk} />
            ) : item.type === 'change' ? (
              <ChangeRow
                change={item.change}
                showKind={item.showKind}
                rowPrefix={`${item.batchCheckedAt}:${item.change.id}`}
                expanded={expanded}
                onToggleField={onToggleField}
              />
            ) : (
              <p className="cl-source-note">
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
  // Added stays default so first paint needs zero archive fetch and highlights new models immediately.
  const [filter, setFilter] = useState<Filter>('added');
  const [includeTiming, setIncludeTiming] = useState(false);
  const [query, setQuery] = useState('');
  const [archive, setArchive] = useState<ChangelogArchive | null>(() => (history.archiveSplit ? loadedArchive : null));
  const [archiveError, setArchiveError] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [openBulks, setOpenBulks] = useState<ReadonlySet<string>>(() => new Set());
  const searchInputRef = useRef<HTMLInputElement>(null);
  const hydrated = useHydrated();
  usePage('Atlas · Changelog');

  const needsArchive = Boolean(history.archiveSplit && (filter === 'all' || filter === 'updated'));

  useEffect(() => {
    if (!history.archiveSplit || archive) return;
    if (filter !== 'all' && filter !== 'updated') return;
    let active = true;
    setArchiveError(false);
    void loadChangelogArchive().then(
      (data) => {
        if (active) setArchive(data);
      },
      () => {
        if (active) setArchiveError(true);
      },
    );
    return () => { active = false; };
  }, [history.archiveSplit, archive, filter, retryToken]);

  // '/' shortcut focuses search, matching Atlas Benchmarks.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      event.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const currentYear = (history.updates[0]?.checkedAt ?? history.baselineFetchedAt).slice(0, 4);

  // Cache formatted batch metadata once per history object.
  const batchMeta = useMemo(
    () =>
      history.updates.map((batch) => {
        const checkedLong = formatUtcDateTime(batch.checkedAt);
        const fetchedLong = formatUtcDateTime(batch.fetchedAt);
        const { datePart, timePart } = splitUtcDateTime(batch.checkedAt, currentYear);
        return {
          batch,
          counts: batch.counts ?? countChanges(batch.changes),
          datePart,
          timePart,
          checkedShort: formatUtcDateTime(batch.checkedAt, 'short'),
          checkedLong,
          fetchedShort: formatUtcDateTime(batch.fetchedAt, 'short'),
          showSource: fetchedLong !== checkedLong,
        };
      }),
    [history, currentYear],
  );

  const totals = useMemo(() => {
    let addedModels = 0;
    let removedModels = 0;
    let updatedAll = 0;
    let nonTiming = 0;
    for (const meta of batchMeta) {
      addedModels += meta.counts.added;
      removedModels += meta.counts.removed;
      updatedAll += meta.counts.updated;
      nonTiming += meta.counts.nonTiming;
    }
    const updatedShown = includeTiming ? updatedAll : nonTiming;
    return {
      all: addedModels + removedModels + updatedShown,
      added: addedModels,
      updated: updatedShown,
      removed: removedModels,
      timingHidden: Math.max(0, updatedAll - nonTiming),
    };
  }, [batchMeta, includeTiming]);

  const normalizedQuery = query.trim().toLowerCase();

  const updates = useMemo(() => {
    const result: PreparedBatch[] = [];
    for (const meta of batchMeta) {
      const { batch, counts } = meta;
      const wantAdded = filter === 'all' || filter === 'added';
      const wantRemoved = filter === 'all' || filter === 'removed';
      const wantUpdated = filter === 'all' || filter === 'updated';

      const raw: ModelChange[] = [];
      if (wantAdded || wantRemoved) {
        for (const change of batch.changes) {
          if ((wantAdded && change.kind === 'added') || (wantRemoved && change.kind === 'removed')) {
            raw.push(change);
          }
        }
      }
      if (wantUpdated) {
        const sourceUpdated = history.archiveSplit
          ? (archive?.[batch.checkedAt] ?? [])
          : batch.changes.filter((change) => change.kind === 'updated');
        for (const change of sourceUpdated) {
          const filteredFields = change.fields.filter(
            (f) => !isEpsilonChange(f.before, f.after) && (includeTiming || !isTimingField(f.field)),
          );
          if (filteredFields.length === 0 && change.fields.length > 0) continue;
          if (!includeTiming && change.fields.length === 0) continue;
          raw.push(filteredFields.length === change.fields.length ? change : { ...change, fields: filteredFields });
        }
      }

      const matched = normalizedQuery
        ? raw.filter((change) =>
            change.name.toLowerCase().includes(normalizedQuery) ||
            change.effortLabel.toLowerCase().includes(normalizedQuery),
          )
        : raw;

      if (matched.length === 0) continue;

      const ordered = orderChanges(matched);
      const entries = buildBatchEntries(batch.checkedAt, ordered, !normalizedQuery);

      const { added, removed, updated } = countChanges(matched);
      const hiddenTiming =
        wantUpdated && !includeTiming && !normalizedQuery
          ? Math.max(0, counts.updated - counts.nonTiming)
          : 0;

      result.push({
        checkedAt: batch.checkedAt,
        fetchedAt: batch.fetchedAt,
        datePart: meta.datePart,
        timePart: meta.timePart,
        checkedShort: meta.checkedShort,
        checkedLong: meta.checkedLong,
        fetchedShort: meta.fetchedShort,
        showSource: meta.showSource,
        summaryParts: { added, removed, updated, hiddenTiming },
        entries,
      });
    }
    return result;
  }, [batchMeta, archive, filter, history.archiveSplit, includeTiming, normalizedQuery]);

  const visibleEntryCount = useMemo(
    () => updates.reduce((sum, b) => sum + b.entries.length, 0),
    [updates],
  );

  const changeCount = normalizedQuery
    ? updates.reduce((n, { summaryParts: counts }) => n + counts.added + counts.removed + counts.updated, 0)
    : totals[filter];

  // Window only the large archive filters; Added and Removed always mount whole for native Ctrl+F.
  const isArchiveFilter = filter === 'all' || filter === 'updated';
  const virtualize = hydrated && isArchiveFilter && visibleEntryCount > VIRTUALIZE_THRESHOLD;
  const showKind = filter === 'all';

  const items = useMemo<VirtualItem[]>(() => {
    if (!virtualize) return [];
    const flat: VirtualItem[] = [];
    for (let i = 0; i < updates.length; i++) {
      const batch = updates[i]!;
      flat.push({
        type: 'header',
        key: `h:${filter}:${includeTiming ? 1 : 0}:${batch.checkedAt}`,
        batch,
        isFirst: i === 0,
        estimatedHeight: i === 0 ? 54 : 60,
      });
      for (const entry of batch.entries) {
        if (entry.type === 'bulk') {
          const isBulkOpen = openBulks.has(entry.key);
          flat.push({
            type: 'bulk',
            key: `${filter}:${entry.key}`,
            entry,
            open: isBulkOpen,
            estimatedHeight: 54,
          });
          if (isBulkOpen) {
            for (const change of entry.changes) {
              flat.push({
                type: 'change',
                key: `b:${filter}:${batch.checkedAt}:${change.id}`,
                batchCheckedAt: batch.checkedAt,
                change,
                showKind,
                estimatedHeight: estimateChangeHeight(change),
              });
            }
          }
        } else {
          flat.push({
            type: 'change',
            key: `c:${filter}:${includeTiming ? 1 : 0}:${batch.checkedAt}:${entry.change.id}`,
            batchCheckedAt: batch.checkedAt,
            change: entry.change,
            showKind,
            estimatedHeight: estimateChangeHeight(entry.change),
          });
        }
      }
      if (batch.showSource) {
        flat.push({
          type: 'source',
          key: `s:${filter}:${batch.checkedAt}`,
          fetchedAt: batch.fetchedAt,
          fetchedShort: batch.fetchedShort,
          estimatedHeight: 26,
        });
      }
    }
    return flat;
  }, [virtualize, updates, filter, includeTiming, showKind, openBulks]);

  const toggleField = useCallback((key: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const toggleBulk = useCallback((key: string) => {
    setOpenBulks((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const preloadArchive = useCallback(() => {
    if (history.archiveSplit && !loadedArchive) void loadChangelogArchive().catch(() => {});
  }, [history.archiveSplit]);

  const selectFilter = useCallback((id: Filter) => {
    setFilter(id);
    if (id === 'all' || id === 'updated') {
      setArchiveError(false);
      preloadArchive();
    }
  }, [preloadArchive]);

  const latest = batchMeta[0];
  const loadingArchive = needsArchive && !archive && !archiveError;
  const showTimingToggle = (filter === 'all' || filter === 'updated') && totals.timingHidden > 0;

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
        className="changelog-workspace mx-7 mt-6 mb-2 min-w-0 max-w-[1080px] rounded-[14px] bg-panel px-7 pt-7 pb-6 [outline:none] min-[1136px]:mx-auto min-[1136px]:w-full short:mt-4 compact:mx-5 mobile:mx-4 mobile:mt-4 mobile:mb-0 phone:mx-0 phone:mt-0 phone:rounded-none phone:px-4 phone:pt-5 phone:pb-5"
      >
        <h1 className="display m-0 text-[30px] leading-[1.15] phone:text-[24px]">Model changes</h1>
        <p className="mt-1.5 mb-0 text-[13.5px] leading-5 text-fg-2">
          {latest
            ? `Data checked ${latest.checkedShort}`
            : `Baseline snapshot ${formatUtcDate(history.baselineFetchedAt)}`}
        </p>

        <div className="cl-toolbar">
          <div role="group" aria-label="Filter model changes" className="cl-segments">
            {filters.map(({ id, label }) => {
              const usesArchive = id === 'all' || id === 'updated';
              return (
                <button
                  key={id}
                  type="button"
                  onPointerEnter={usesArchive ? preloadArchive : undefined}
                  onFocus={usesArchive ? preloadArchive : undefined}
                  onClick={() => selectFilter(id)}
                  aria-pressed={filter === id}
                  className="cl-segment"
                >
                  <span>{label}</span>
                  <span className="cl-segment-count" aria-hidden="true">{formatCount(totals[id])}</span>
                </button>
              );
            })}
          </div>

          <div className="cl-search">
            <Search size={14} aria-hidden="true" className="cl-search-icon" />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              placeholder="Search models…"
              aria-label="Search models"
              onInput={(event) => setQuery(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && query) {
                  setQuery('');
                }
              }}
            />
            {query ? (
              <button
                type="button"
                className="cl-search-clear"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
              >
                ×
              </button>
            ) : (
              <kbd className="cl-search-kbd" aria-hidden="true">/</kbd>
            )}
          </div>
        </div>

        {(showTimingToggle || normalizedQuery) && (
          <div className="cl-subbar">
            {showTimingToggle ? (
              <button
                type="button"
                role="switch"
                aria-checked={includeTiming}
                className="cl-switch-btn"
                onClick={() => setIncludeTiming((current) => !current)}
              >
                <span className="cl-switch" aria-hidden="true" />
                <span>Include speed &amp; time</span>
                {!normalizedQuery && !includeTiming && (
                  <span className="cl-switch-count">+{formatCount(totals.timingHidden)}</span>
                )}
              </button>
            ) : (
              <span />
            )}
            {normalizedQuery && (
              <span className="text-[12px] text-fg-3 tabular-nums">
                {wholeCount.format(changeCount)} {changeCount === 1 ? 'match' : 'matches'}
              </span>
            )}
          </div>
        )}

        <div aria-live="polite" aria-atomic="true" className="sr-only">
          {(!needsArchive || archive) && `${changeCount} ${changeCount === 1 ? 'change' : 'changes'} shown`}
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
          <div className="my-10 flex flex-wrap items-center gap-3 text-[14px] leading-7 text-fg-2">
            <span>
              {normalizedQuery
                ? `No changes match “${query.trim()}”.`
                : history.updates.length
                  ? 'No changes match this filter. Choose another filter or All.'
                  : `No changes recorded yet. History starts with the ${formatUtcDate(history.baselineFetchedAt)} snapshot. Entries appear after the next data update.`}
            </span>
            {normalizedQuery && (
              <>
                <button
                  type="button"
                  className="rounded-md border border-line-2 px-2.5 py-1 text-[12.5px] font-[550] text-fg hover:border-accent hover:text-accent"
                  onClick={() => {
                    setQuery('');
                  }}
                >
                  Clear search
                </button>
                {filter !== 'all' && (
                  <button
                    type="button"
                    className="rounded-md border border-line-2 px-2.5 py-1 text-[12.5px] font-[550] text-accent hover:border-accent"
                    onClick={() => selectFilter('all')}
                  >
                    Search All
                  </button>
                )}
              </>
            )}
          </div>
        ) : virtualize ? (
          <VirtualChangelogList
            items={items}
            expanded={expanded}
            onToggleField={toggleField}
            onToggleBulk={toggleBulk}
          />
        ) : (
          updates.map((batch, batchIndex) => (
            <section key={batch.checkedAt} aria-label={`Changes checked ${batch.checkedLong}`}>
              <BatchHeader batch={batch} isFirst={batchIndex === 0} />
              {batch.entries.map((entry) => {
                if (entry.type === 'bulk') {
                  const isBulkOpen = openBulks.has(entry.key);
                  return (
                    <div key={entry.key}>
                      <BulkMigrationRow entry={entry} open={isBulkOpen} onToggle={toggleBulk} />
                      {isBulkOpen &&
                        entry.changes.map((change) => (
                          <ChangeRow
                            key={change.id}
                            change={change}
                            showKind={showKind}
                            rowPrefix={`${batch.checkedAt}:${change.id}`}
                            expanded={expanded}
                            onToggleField={toggleField}
                          />
                        ))}
                    </div>
                  );
                }
                return (
                  <ChangeRow
                    key={entry.key}
                    change={entry.change}
                    showKind={showKind}
                    rowPrefix={`${batch.checkedAt}:${entry.change.id}`}
                    expanded={expanded}
                    onToggleField={toggleField}
                  />
                );
              })}
              {batch.showSource && (
                <p className="cl-source-note">Source snapshot {batch.fetchedShort}</p>
              )}
            </section>
          ))
        )}
      </main>
      <footer className="phone:border-t phone:border-line mx-7 flex max-w-[1080px] flex-wrap items-center justify-between gap-x-5 gap-y-1 px-0 py-3 text-[12px] leading-5 text-fg-3 min-[1136px]:mx-auto min-[1136px]:w-full short:py-2 compact:mx-5 mobile:mx-4 phone:mx-0 phone:px-4 phone:pt-5 phone:pb-[calc(20px+env(safe-area-inset-bottom))]">
        <span>
          Data from{' '}
          <a href={history.source} target="_blank" rel="noreferrer" className="underline-offset-4 hover:text-accent hover:underline">
            Artificial Analysis
          </a>
        </span>
        <span>Tracking since {formatUtcDate(history.baselineFetchedAt, 'short')}</span>
      </footer>
    </div>
  );
}
