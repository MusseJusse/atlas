import type { FieldChange, ModelChange } from './data/schema';
import { formatDuration } from './formatModel';

type FieldInfo = {
  label: string;
  unit: 'text' | 'score' | 'dollars' | 'total' | 'price' | 'seconds' | 'speed' | 'count';
  /** Which direction is an improvement, for fields that have one. */
  better?: 'higher' | 'lower';
};

const fields = {
  id: { label: 'Model ID', unit: 'text' },
  family: { label: 'Model family', unit: 'text' },
  name: { label: 'Name', unit: 'text' },
  variant: { label: 'Variant', unit: 'text' },
  lab: { label: 'Lab ID', unit: 'text' },
  labName: { label: 'Lab', unit: 'text' },
  released: { label: 'Release date', unit: 'text' },
  open: { label: 'Open weights', unit: 'text' },
  deprecated: { label: 'Deprecated', unit: 'text' },
  effort: { label: 'Reasoning ID', unit: 'text' },
  effortLabel: { label: 'Reasoning', unit: 'text' },
  effortOrder: { label: 'Reasoning order', unit: 'count' },
  intelligence: { label: 'Intelligence index', unit: 'score', better: 'higher' },
  omniscience: { label: 'AA-Omniscience', unit: 'score', better: 'higher' },
  terminalBench40: { label: 'Terminal-Bench 4.0', unit: 'score', better: 'higher' },
  frontierCode20: { label: 'FrontierCode 2.0', unit: 'score', better: 'higher' },
  codingCost: { label: 'Coding cost per task', unit: 'dollars', better: 'lower' },
  codingTokens: { label: 'Coding tokens per task', unit: 'count', better: 'lower' },
  codingTime: { label: 'Coding time per task', unit: 'seconds', better: 'lower' },
  codingTokensTotal: { label: 'Coding total tokens', unit: 'count', better: 'lower' },
  codingCostTotal: { label: 'Coding total cost', unit: 'total', better: 'lower' },
  cost: { label: 'Cost per task', unit: 'dollars', better: 'lower' },
  costTotal: { label: 'Total cost', unit: 'total', better: 'lower' },
  tokens: { label: 'Tokens per task', unit: 'count', better: 'lower' },
  tokensTotal: { label: 'Total tokens', unit: 'count', better: 'lower' },
  speed: { label: 'Output speed', unit: 'speed', better: 'higher' },
  time: { label: 'Time per task', unit: 'seconds', better: 'lower' },
  inputPrice: { label: 'Input price', unit: 'price', better: 'lower' },
  outputPrice: { label: 'Output price', unit: 'price', better: 'lower' },
  context: { label: 'Context tokens', unit: 'count', better: 'higher' },
} as const satisfies Record<FieldChange['field'], FieldInfo>;

export function fieldLabel(field: FieldChange['field']) {
  return fields[field].label;
}

/** Four significant figures, or whole numbers from 1,000 up. Each later format adds a digit. */
const numbers = [0, 1, 2, 3, 4].map((extra) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: extra, maximumSignificantDigits: 4 + extra, roundingPriority: 'morePrecision' }));
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function formatNumber(value: number, unit: FieldInfo['unit'], number: Intl.NumberFormat) {
  switch (unit) {
    case 'total': return number === numbers[0] ? currency.format(value) : `$${number.format(value)}`;
    case 'dollars':
    case 'price': return `$${number.format(value)}`;
    case 'seconds': return number === numbers[0] ? formatDuration(value) : `${number.format(value)}s`;
    case 'speed':
    case 'text':
    case 'score':
    case 'count': return number.format(value);
  }
}

function formatValue(value: FieldChange['before'], unit: FieldInfo['unit'], number: Intl.NumberFormat) {
  if (value === null) return 'Not reported';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return typeof value === 'number' ? formatNumber(value, unit, number) : value;
}

/** How far a number moved, in points or seconds where those say more than a percentage. */
function deltaText(change: number, before: number, unit: FieldInfo['unit']) {
  const size = Math.abs(change);
  const sign = change > 0 ? '+' : '−';
  if (unit === 'score') return size < 0.005 ? '<0.01' : `${sign}${+size.toFixed(size < 10 ? 2 : 1)}`;
  if (unit === 'seconds') return size < 0.05 ? '<0.1s' : `${sign}${size < 1 ? `${size.toFixed(1)}s` : formatDuration(size)}`;
  if (before === 0) return null;
  const percent = (size / Math.abs(before)) * 100;
  return percent < 0.05 ? '<0.1%' : `${sign}${percent.toFixed(percent < 10 ? 1 : 0)}%`;
}

/** Null when there's no size to show. */
function formatDelta({ before, after }: FieldChange, { unit, better }: FieldInfo) {
  if (typeof before !== 'number' || typeof after !== 'number') return null;
  const change = after - before;
  const text = deltaText(change, before, unit);
  const slight = unit === 'score' ? Math.abs(change) < 0.1 : Math.abs(change) < Math.abs(before) / 100;
  return text === null ? null : { text, tone: slight || !better ? 'flat' : change > 0 === (better === 'higher') ? 'pos' : 'neg' } as const;
}

const suffixes: Partial<Record<FieldInfo['unit'], string>> = { speed: 'tok/s', price: '/ 1M' };

/** Values rounded to fit every column, with more digits when rounding would hide the change. */
export function formatChange(change: FieldChange) {
  const info: FieldInfo = fields[change.field];
  const texts = numbers.map((number) => ({ before: formatValue(change.before, info.unit, number), after: formatValue(change.after, info.unit, number) }));
  const { before, after } = texts.find((text) => text.before !== text.after) ?? texts[0]!;
  return { label: info.label, before, after, suffix: suffixes[info.unit], delta: formatDelta(change, info) };
}

const effortOrder = ['non-reasoning', 'minimal', 'low', 'medium', 'default', 'high', 'xhigh', 'max', 'persistent'];
const kindOrder = { added: 0, removed: 1, updated: 2 } as const satisfies Record<ModelChange['kind'], number>;

/** One change shared by every listed effort of a model. */
export type ChangeEntry = { change: ModelChange; efforts: string[] };
/** The same field appearing on, or vanishing from, dozens of models at once. */
export type BulkEntry = { field: FieldChange['field']; verb: 'added' | 'cleared'; entries: ChangeEntry[] };
const bulkThreshold = 40;

/** Added, then removed, then updated models, with identical effort rows merged. */
export function mergeEfforts(changes: readonly ModelChange[]): ChangeEntry[] {
  const byModel = Map.groupBy(changes, ({ kind, name }) => `${kindOrder[kind]} ${name}`);
  const ordered = [...byModel.values()]
    .sort((a, b) => kindOrder[a[0]!.kind] - kindOrder[b[0]!.kind])
    .flatMap((rows) => rows.toSorted((a, b) => effortOrder.indexOf(a.effortLabel.toLowerCase()) - effortOrder.indexOf(b.effortLabel.toLowerCase())));
  return [...Map.groupBy(ordered, ({ kind, name, fields }) => JSON.stringify([kind, name, fields])).values()]
    .map((rows) => ({ change: rows[0]!, efforts: rows.map((row) => row.effortLabel.toLowerCase()) }));
}

/** Pull out fields that dozens of models gained or lost together, which would bury the rest of the batch. */
export function splitBulk(entries: readonly ChangeEntry[]): { bulk: BulkEntry[]; rest: ChangeEntry[] } {
  const groups = Map.groupBy(entries, ({ change: { fields: [first, second] } }) => {
    if (!first || second || (first.before !== null && first.after !== null)) return null;
    return `${first.before === null ? 'added' : 'cleared'} ${first.field}`;
  });
  const bulk = [...groups].flatMap(([key, entries]): BulkEntry[] => {
    const field = entries[0]?.change.fields[0];
    return key && field && entries.length >= bulkThreshold ? [{ field: field.field, verb: field.before === null ? 'added' : 'cleared', entries }] : [];
  });
  const collapsed = new Set(bulk.flatMap((group) => group.entries));
  return { bulk, rest: entries.filter((entry) => !collapsed.has(entry)) };
}
