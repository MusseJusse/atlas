import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ReactNode } from 'react';
import history from 'virtual:changelog';
import archiveUrl from 'virtual:changelog-archive-url';
import { fieldLabel, formatChange, mergeEfforts, splitBulk, type BulkEntry, type ChangeEntry } from './changelog-format';
import { archivedChanges, countChanges, isTimingField, type Archive, type ChangeSummary } from './data/changelog';
import { formatUtcDate, withoutYear } from './formatDate';
import { capitalize, shortName } from './formatModel';
import { useSearchShortcut } from './hooks';
import { ChevronDown, Search } from './Icons';
import { LoadMore } from './LoadMore';
import { SiteHeader } from './SiteHeader';
import './changelog.css';

const kinds = ['all', 'added', 'updated', 'removed'] as const;
type Kind = (typeof kinds)[number];
/** Updated models are too many to bundle, so these two filters download the archive. */
const needsArchive = (kind: Kind) => kind === 'all' || kind === 'updated';

let download: Promise<Archive> | undefined;
/** A failed download is forgotten, so the next call tries again. */
function loadArchive() {
  download ??= fetch(archiveUrl).then((response) => {
    if (!response.ok) throw new Error(`Failed to load change history (${response.status})`);
    return response.json();
  });
  download.catch(() => { download = undefined; });
  return download;
}

const count = new Intl.NumberFormat('en');
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const shortCount = (value: number) => (value >= 10_000 ? compact : count).format(value);
const plural = (amount: number, one: string, many: string) => `${count.format(amount)} ${amount === 1 ? one : many}`;
const latestCheck = history.updates[0]?.checkedAt ?? history.baselineFetchedAt;
const checkedAtText = (checkedAt: string) => `${formatUtcDate(checkedAt)}, ${checkedAt.slice(11, 16)} UTC`;
const total = (key: keyof ChangeSummary['updates'][number]['counts']) => history.updates.reduce((sum, batch) => sum + batch.counts[key], 0);
const totals = { added: total('added'), removed: total('removed'), updated: total('updated'), nonTiming: total('nonTiming') };
const actionButton = 'rounded-md border border-line-2 px-2.5 py-1 text-[12.5px] font-[550] hover:border-accent hover:text-accent';

/** Every batch with changes that match. Without the archive, filters that need it match nothing. */
function filterHistory(archive: Archive | null, { kind, timing, search }: { kind: Kind; timing: boolean; search: string }) {
  const full = needsArchive(kind);
  if (full && !archive) return [];
  return history.updates.flatMap((batch) => {
    const changes = [...batch.changes, ...(full && archive ? archivedChanges(archive, batch.checkedAt) : [])]
      .map((change) => (change.kind === 'updated' && !timing ? { ...change, fields: change.fields.filter((field) => !isTimingField(field)) } : change))
      .filter((change) =>
        (kind === 'all' || kind === change.kind) && (change.kind !== 'updated' || change.fields.length > 0) &&
        `${change.name} ${change.effortLabel}`.toLowerCase().includes(search));
    const hidden = full && !timing && !search ? batch.counts.updated - batch.counts.nonTiming : 0;
    // Models left out because only their speed or time changed are counted as hidden.
    return changes.length ? [{ checkedAt: batch.checkedAt, changes, hidden, counts: countChanges(changes) }] : [];
  });
}

export function Changelog() {
  const [{ kind, timing, query, limit }, setView] = useState({ kind: 'added' as Kind, timing: false, query: '', limit: 1 });
  const [archive, setArchive] = useState<Archive | 'loading' | 'failed'>('loading');
  const search = query.trim().toLowerCase();
  const show = (patch: Partial<{ kind: Kind; timing: boolean; query: string }>) => setView((view) => ({ ...view, limit: 1, ...patch }));

  function choose(kind: Kind) {
    show({ kind });
    if (!needsArchive(kind) || typeof archive === 'object') return;
    setArchive('loading');
    loadArchive().then(setArchive, () => setArchive('failed'));
  }

  const batches = useMemo(() => filterHistory(typeof archive === 'object' ? archive : null, { kind, timing, search }), [archive, kind, timing, search]);

  const full = needsArchive(kind);
  // Added and Removed are short enough to mount whole, so the browser's own find reaches every entry.
  const mounted = full ? limit : Infinity;
  const { sections, more } = useSections(batches, { showKind: kind === 'all', collapse: !search, keep: !full, limit: mounted });
  const waiting = full && typeof archive === 'string';
  const updatedTotal = timing ? totals.updated : totals.nonTiming;
  const segmentCounts = { ...totals, updated: updatedTotal, all: totals.added + totals.removed + updatedTotal };
  const shown = batches.reduce((sum, { counts }) => sum + counts.added + counts.removed + counts.updated, 0);

  return (
    <div className="min-h-dvh select-text">
      <a href="#changelog-workspace" className="sr-only skip-link">Skip to changelog</a>
      <SiteHeader current="changelog" />
      <main id="changelog-workspace" tabIndex={-1} className="page-sheet px-7 pt-7 pb-6 phone:px-4 phone:pt-5 phone:pb-5">
        <h1 className="display m-0 text-[30px] leading-[1.15] phone:text-[24px]">Model changes</h1>
        <p className="mt-1.5 mb-0 text-[13.5px] leading-5 text-fg-2">
          Data checked {checkedAtText(latestCheck)}
        </p>
        <Toolbar kind={kind} query={query} counts={segmentCounts} choose={choose} search={(query) => show({ query })} />
        <p className="sr-only" role="status">{!waiting && `${plural(shown, 'change', 'changes')} shown`}</p>
        {(full || search) && (
          <div className="cl-subbar">
            {full && <TimingSwitch on={timing} searching={search !== ''} toggle={() => show({ timing: !timing })} />}
            {search && <span className="ml-auto text-[12px] text-fg-3">{plural(shown, 'match', 'matches')}</span>}
          </div>
        )}
        {waiting && <ArchiveStatus failed={archive === 'failed'} retry={() => choose(kind)} />}
        {!shown && !waiting && <NoChanges query={query.trim()} clear={() => show({ query: '' })} searchAll={kind === 'all' ? undefined : () => choose('all')} />}
        {sections}
        {more && (
          <LoadMore key={`${kind} ${timing} ${search} ${limit}`} onVisible={() => setView((view) => ({ ...view, limit: limit + 1 }))}>Loading older changes…</LoadMore>
        )}
      </main>
      <footer className="page-foot">
        <span>Data from <a href={history.source} target="_blank" rel="noreferrer">Artificial Analysis</a></span>
        <span>Tracking since {formatUtcDate(history.baselineFetchedAt)}</span>
      </footer>
    </div>
  );
}

function Toolbar({ kind, query, counts, choose, search }: {
  kind: Kind;
  query: string;
  counts: Record<Kind, number>;
  choose: (kind: Kind) => void;
  search: (query: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useSearchShortcut(() => input.current?.focus());
  return (
    <div className="cl-toolbar">
      <div role="group" aria-label="Filter model changes" className="cl-segments">
        {kinds.map((id) => {
          const preload = () => { if (needsArchive(id)) void loadArchive(); };
          return (
            <button key={id} className="cl-segment" aria-pressed={kind === id} onClick={() => choose(id)} onPointerEnter={preload} onFocus={preload}>
              <span>{capitalize(id)}</span>
              <span className="cl-segment-count" aria-hidden="true">{shortCount(counts[id])}</span>
            </button>
          );
        })}
      </div>
      <div className="cl-search">
        <Search size={14} aria-hidden="true" className="cl-search-icon" />
        <input ref={input} type="search" value={query} placeholder="Search models…" aria-label="Search models"
          onChange={(event) => search(event.currentTarget.value)}
          onKeyDown={(event) => { if (event.key === 'Escape') search(''); }} />
        {query ? (
          <button className="cl-search-clear" aria-label="Clear search" onClick={() => {
            search('');
            input.current?.focus();
          }}>×</button>
        ) : <kbd className="cl-search-kbd" aria-hidden="true">/</kbd>}
      </div>
    </div>
  );
}

function TimingSwitch({ on, searching, toggle }: { on: boolean; searching: boolean; toggle: () => void }) {
  return (
    <button role="switch" aria-checked={on} className="cl-switch-btn" onClick={toggle}>
      <span className="cl-switch" aria-hidden="true" />
      Include speed &amp; time
      {!on && !searching && <span className="cl-switch-count">+{shortCount(totals.updated - totals.nonTiming)}</span>}
    </button>
  );
}

function ArchiveStatus({ failed, retry }: { failed: boolean; retry: () => void }) {
  if (!failed) return <p className="cl-message" role="status">Loading full change history…</p>;
  return (
    <div className="cl-message" role="alert">
      Could not load the full change history. <button className={actionButton} onClick={retry}>Retry</button>
    </div>
  );
}

function NoChanges({ query, clear, searchAll }: { query: string; clear: () => void; searchAll: (() => void) | undefined }) {
  if (!query) return <div className="cl-message">No changes recorded yet.</div>;
  return (
    <div className="cl-message">
      No changes match “{query}”.
      <button className={actionButton} onClick={clear}>Clear search</button>
      {searchAll && <button className={`${actionButton} text-accent`} onClick={searchAll}>Search All</button>}
    </div>
  );
}

/** Rows added to the page at a time. A batch can have hundreds, which would stall scrolling. */
const sectionRows = 20;

/** The first `limit` sections. Each is built once, as the reader reaches it, so the ones already on the page don't render again. */
function useSections(batches: ReturnType<typeof filterHistory>, { limit, ...options }: Parameters<typeof batchSections>[1] & { limit: number }) {
  const { built, pending } = useMemo(() => ({ built: [] as ReactNode[], pending: batchSections(batches, options) }), [batches]);
  // Build one extra, which tells whether there are more.
  while (built.length <= limit) {
    const next = pending.next();
    if (next.done) break;
    built.push(next.value);
  }
  return { sections: built.slice(0, limit), more: built.length > limit };
}

/** Each batch as one or more sections, the first with its heading. */
function* batchSections(batches: ReturnType<typeof filterHistory>, { showKind, collapse, keep }: {
  showKind: boolean;
  /** Fold rows that dozens of models share. A search shows them all. */
  collapse: boolean;
  /** Leave every row on the page. */
  keep: boolean;
}) {
  for (const { changes, ...heading } of batches) {
    const merged = mergeEfforts(changes);
    const { bulk, rest } = collapse ? splitBulk(merged) : { bulk: [], rest: merged };
    for (let start = 0; start === 0 || start < rest.length; start += sectionRows) {
      yield (
        <Section key={`${heading.checkedAt} ${start}`} keep={keep || (start === 0 && bulk.length > 0)}>
          {start === 0 && <BatchHeading {...heading} />}
          {start === 0 && bulk.map((group) => <BulkRow key={`${group.verb} ${group.field}`} {...group} showKind={showKind} />)}
          {rest.slice(start, start + sectionRows).map((entry) => <ChangeRow key={`${entry.change.kind} ${entry.change.id}`} {...entry} showKind={showKind} />)}
        </Section>
      );
    }
  }
}

/** Drops its rows while far off screen and holds their space, so a long scroll doesn't fill the page with thousands of them. */
function Section({ keep, children }: { keep: boolean; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [emptyHeight, setEmptyHeight] = useState<number | null>(null);
  useEffect(() => {
    const section = ref.current;
    if (keep || !section) return;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries.at(-1);
      if (entry?.isIntersecting) setEmptyHeight(null);
      // Removing the focused row would send the keyboard back to the top of the page.
      else if (entry && !section.contains(document.activeElement)) setEmptyHeight((height) => height ?? entry.boundingClientRect.height);
    }, { rootMargin: '2000px 0px' });
    observer.observe(section);
    return () => observer.disconnect();
  }, [keep]);
  // A section emptied under one filter can carry over to another that keeps every row.
  const empty = !keep && emptyHeight !== null;
  return <section ref={ref} style={{ height: empty ? emptyHeight : undefined }}>{!empty && children}</section>;
}

function BatchHeading({ checkedAt, counts: { added, removed, updated }, hidden }: Omit<ReturnType<typeof filterHistory>[number], 'changes'>) {
  return (
    <h2 className="cl-batch-hd">
      <span className="cl-batch-when">
        <time dateTime={checkedAt} className="cl-batch-date">{withoutYear(formatUtcDate(checkedAt), latestCheck)}</time>
        <span className="cl-batch-time">{checkedAt.slice(11, 16)} UTC</span>
      </span>
      <span className="cl-batch-summary">
        {added > 0 && <span className="cl-sum-added">+{count.format(added)} added</span>}
        {removed > 0 && <span className="cl-sum-removed">−{count.format(removed)} removed</span>}
        {updated > 0 && <span className="cl-sum-updated">{count.format(updated)} updated</span>}
        {hidden > 0 && <span>{count.format(hidden)} hidden</span>}
      </span>
    </h2>
  );
}

function BulkRow({ field, verb, entries, showKind }: BulkEntry & { showKind: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="cl-row cl-row-compact">
        <button className="cl-bulk" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span><b>{fieldLabel(field)}</b> {verb} for <b>{count.format(new Set(entries.map((entry) => entry.change.name)).size)} models</b></span>
          <span className="cl-bulk-action">{open ? 'Hide' : 'Show'}<ChevronDown size={13} aria-hidden="true" className={open ? 'rotate-180' : undefined} /></span>
        </button>
      </div>
      {open && entries.map((entry) => <ChangeRow key={entry.change.id} {...entry} showKind={showKind} />)}
    </>
  );
}

function ChangeRow({ change: { kind, name, fields }, efforts, showKind }: ChangeEntry & { showKind: boolean }) {
  return (
    <article className={fields.length ? 'cl-row' : 'cl-row cl-row-compact'}>
      <div className="cl-row-hd">
        {showKind && <span className={`cl-kind cl-kind-${kind}`}>{capitalize(kind)}</span>}
        {!showKind && kind !== 'updated' && <span className={`cl-dot cl-dot-${kind}`} aria-hidden="true" />}
        <div className="cl-model">
          <h3 className="cl-model-name">{shortName({ name })}</h3>
          <span className="cl-efforts">{efforts.join(', ')}</span>
        </div>
      </div>
      {kind === 'removed' && <p className="cl-removed-note">No longer listed on Artificial Analysis</p>}
      {fields.length > 0 && (
        <table className="cl-table">
          <caption className="sr-only">Changed values for {name}, {efforts.join(', ')}</caption>
          <thead className="sr-only"><tr><th scope="col">Field</th><th scope="col">Before and after</th><th scope="col">Change</th></tr></thead>
          <tbody>
            {fields.map((field) => {
              const { label, before, after, suffix, delta } = formatChange(field);
              const unit = suffix && <span className="cl-val-unit">{suffix}</span>;
              const tone = field.field !== 'deprecated' ? 'cl-val-after' : field.after ? 'cl-delta-neg' : 'cl-delta-pos';
              return (
                <tr key={field.field} className="cl-field-row">
                  <th scope="row" className="cl-field-label">{label}</th>
                  <td className={`cl-field-vals ${typeof field.after === 'string' ? 'cl-field-vals-wrap' : ''}`}>
                    {field.before === null
                      ? <span className="cl-val-new">New</span>
                      : <><span className="cl-val-before">{before}</span>{field.after === null && unit}<span className="cl-val-arrow" aria-hidden="true">→</span></>}
                    {field.after === null ? <span className="cl-val-muted">{after}</span> : <><span className={tone}>{after}</span>{unit}</>}
                  </td>
                  <td className={`cl-field-delta cl-delta-${delta?.tone ?? 'flat'}`}>{delta?.text}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </article>
  );
}
