import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { subscriptionSchema } from '../src/data/subscription-schema.ts';
import {
  historySchema,
  modelFields,
  snapshotSchema,
  type BenchmarkSnapshot,
  type ChangeHistory,
  type SnapshotModel,
} from '../src/data/schema.ts';
import { defaultSelected } from '../src/model-presentation.ts';
import { efficiencySeries } from '../src/efficiency-data.ts';
import { countChanges, isEpsilonChange } from '../src/data/changelog.ts';

const labFields = ['lab', 'labName'] as const;
const familyFields = ['family', 'name', 'released'] as const;
// Stored as 0 or 1.
const flagFields = ['open', 'deprecated'] as const;
const effortFields = ['effort', 'effortLabel', 'effortOrder'] as const;
type GroupedField = 'id' | (typeof labFields | typeof familyFields | typeof flagFields | typeof effortFields)[number];
const measureFields = modelFields.filter(
  (field): field is Exclude<(typeof modelFields)[number], GroupedField> =>
    !(['id', ...labFields, ...familyFields, ...flagFields, ...effortFields] as readonly string[]).includes(field),
);

/** Store each distinct tuple of `fields` once as columns, and give every row the index of its tuple. */
function dictionary<Row, Field extends keyof Row>(rows: readonly Row[], fields: readonly Field[]) {
  const seen = new Map<string, number>();
  const columns = fields.map((): Row[Field][] => []);
  const index = rows.map((row) => {
    const values = fields.map((field) => row[field]);
    const key = JSON.stringify(values);
    let id = seen.get(key);
    if (id === undefined) {
      id = seen.size;
      seen.set(key, id);
      values.forEach((value, column) => columns[column]!.push(value));
    }
    return id;
  });
  return { columns, index };
}

/**
 * Lossless, compact form of the snapshot for the bundle. Family, lab and effort fields repeat across
 * a family's effort rows, so each distinct tuple is stored once. Most ids are `family` or
 * `family-effort`, so those are stored as 0 or 1 instead of the string.
 */
function encodeSnapshot(
  models: readonly SnapshotModel[],
  measures: readonly (typeof measureFields)[number][] = measureFields,
) {
  const labs = dictionary(models, labFields);
  const families = dictionary(
    models.map((model, row) => ({
      ...model,
      open: Number(model.open),
      deprecated: Number(model.deprecated),
      labIndex: labs.index[row]!,
    })),
    [...familyFields, ...flagFields, 'labIndex'],
  );
  const efforts = dictionary(models, effortFields);
  const ids = models.map((model) =>
    model.id === model.family ? 0 : model.id === `${model.family}-${model.effort}` ? 1 : model.id,
  );
  const rows = [families.index, efforts.index, ids, ...measures.map((field) => models.map((model) => model[field]))];
  return [labs.columns, families.columns, efforts.columns, rows] as const;
}

/** Module source that rebuilds `Snapshot['models']` from `encodeSnapshot` output in one pass. */
function snapshotModule(
  snapshot: BenchmarkSnapshot,
  measures: readonly (typeof measureFields)[number][] = measureFields,
) {
  const fieldAt = (fields: readonly string[], table: string, row: string) =>
    fields.map((field, column) => `${field}:${table}[${column}][${row}]`);
  const props = [
    'id:c===0?f[0][a]:c===1?f[0][a]+"-"+e[0][b]:c',
    ...fieldAt(familyFields, 'f', 'a'),
    ...flagFields.map((field, column) => `${field}:f[${familyFields.length + column}][a]===1`),
    ...fieldAt(labFields, 'l', 'k'),
    ...fieldAt(effortFields, 'e', 'b'),
    ...measures.map((field, column) => `${field}:r[${column + 3}][i]`),
  ];
  return `const [l, f, e, r] = JSON.parse(${JSON.stringify(JSON.stringify(encodeSnapshot(snapshot.models, measures)))});
const n = r[0].length;
const models = new Array(n);
for (let i = 0; i < n; i++) {
  const a = r[0][i], b = r[1][i], c = r[2][i], k = f[${familyFields.length + flagFields.length}][a];
  models[i] = {${props.join(',')}};
}
export default {
  fetchedAt: ${JSON.stringify(snapshot.fetchedAt)},
  sourceHash: ${JSON.stringify(snapshot.sourceHash)},
  models,
};`;
}

/** Shorten archived numbers, keeping what the changelog prints: cents for total costs, significant digits for the rest. */
function roundArchivePair(
  field: string,
  before: string | number | boolean | null,
  after: string | number | boolean | null,
): [string | number | boolean | null, string | number | boolean | null] {
  if (typeof before !== 'number' && typeof after !== 'number') return [before, after];
  if (field === 'costTotal' || field === 'codingCostTotal') {
    const cents = (v: typeof before) => (typeof v === 'number' ? Number(v.toFixed(2)) : v);
    if (cents(before) !== cents(after)) return [cents(before), cents(after)];
  }
  const r = (v: string | number | boolean | null, p: number) =>
    typeof v === 'number' && !Number.isInteger(v) ? Number(v.toPrecision(p)) : v;
  for (let p = 5; p <= 8; p++) {
    const rb = r(before, p);
    const ra = r(after, p);
    if (rb !== ra || before === after) return [rb, ra];
  }
  return [before, after];
}

function encodeUpdatedArchive(history: ChangeHistory) {
  const strings: string[] = [];
  const indexOf = new Map<string, number>();
  const intern = (value: string) => {
    const existing = indexOf.get(value);
    if (existing !== undefined) return existing;
    const id = strings.length;
    strings.push(value);
    indexOf.set(value, id);
    return id;
  };
  const models: [number, number, number][] = [];
  const modelOf = new Map<string, number>();
  const internModel = (id: string, name: string, effortLabel: string) => {
    const key = `${id}\0${name}\0${effortLabel}`;
    const existing = modelOf.get(key);
    if (existing !== undefined) return existing;
    const idx = models.length;
    models.push([intern(id), intern(name), intern(effortLabel)]);
    modelOf.set(key, idx);
    return idx;
  };
  const encodeValue = (value: string | number | boolean | null) =>
    typeof value === 'string' ? [intern(value)] : value;

  const batches: [string, number][] = [];
  const mCol: number[] = [];
  const fCount: number[] = [];
  const fCol: number[] = [];
  const bCol: unknown[] = [];
  const aCol: unknown[] = [];
  for (const batch of history.updates) {
    const updated = batch.changes
      .filter((change) => change.kind === 'updated')
      .map((change) => ({
        ...change,
        fields: change.fields.filter((field) => !isEpsilonChange(field.before, field.after)),
      }))
      .filter((change) => change.fields.length > 0);
    if (updated.length === 0) continue;
    batches.push([batch.checkedAt, updated.length]);
    for (const change of updated) {
      mCol.push(internModel(change.id, change.name, change.effortLabel));
      fCount.push(change.fields.length);
      for (const field of change.fields) {
        fCol.push(intern(field.field));
        const [rb, ra] = roundArchivePair(field.field, field.before, field.after);
        bCol.push(encodeValue(rb));
        aCol.push(encodeValue(ra));
      }
    }
  }
  return { s: strings, m: models, t: batches, r: [mCol, fCount, fCol, bCol, aCol] };
}

function summaryChangelogModule(history: ChangeHistory) {
  const strings: string[] = [];
  const indexOf = new Map<string, number>();
  const intern = (value: string) => {
    const existing = indexOf.get(value);
    if (existing !== undefined) return existing;
    const index = strings.length;
    strings.push(value);
    indexOf.set(value, index);
    return index;
  };
  const updates = history.updates.map((batch) => {
    const { added, updated, removed, nonTiming } = countChanges(batch.changes);
    const changes: unknown[] = [];
    for (const change of batch.changes) {
      if (change.kind === 'added') {
        const tuple: unknown[] = [change.id, intern(change.name), intern(change.effortLabel)];
        if (change.fields.length) tuple.push(0, change.fields);
        changes.push(tuple);
      } else if (change.kind === 'removed') {
        const tuple: unknown[] = [change.id, intern(change.name), intern(change.effortLabel), 1];
        if (change.fields.length) tuple.push(change.fields);
        changes.push(tuple);
      }
    }
    return [batch.checkedAt, batch.previousFetchedAt, batch.fetchedAt, added, updated, removed, nonTiming, changes];
  });
  return `const [s, u] = JSON.parse(${JSON.stringify(JSON.stringify([strings, updates]))});
export default {
  source: ${JSON.stringify(history.source)},
  baselineFetchedAt: ${JSON.stringify(history.baselineFetchedAt)},
  archiveSplit: true,
  updates: u.map(([c, p, f, a, d, r, q, g]) => ({
    checkedAt: c,
    previousFetchedAt: p,
    fetchedAt: f,
    counts: { added: a, updated: d, removed: r, nonTiming: q },
    changes: g.map((x) => ({
      id: x[0],
      name: s[x[1]],
      effortLabel: s[x[2]],
      kind: x[3] === 1 ? 'removed' : 'added',
      fields: x[4] || [],
    })),
  })),
};`;
}

/** Bundle validated data as compact JSON literals that parse fast, and split the changelog archive into its own asset. */
export function benchmarkData(): Plugin {
  const moduleId = '\0virtual:benchmarks';
  const coreModuleId = '\0virtual:benchmarks-core';
  const efficiencyModuleId = '\0virtual:benchmarks-efficiency';
  const source = new URL('../src/data/benchmarks.json', import.meta.url);
  const historyId = '\0virtual:changelog';
  const historyArchiveUrlId = '\0virtual:changelog-archive-url';
  const historySource = new URL('../src/data/changelog.json', import.meta.url);
  let isBuild = false;
  let snapshotCache: Promise<BenchmarkSnapshot> | undefined;
  let historyCache: Promise<ChangeHistory> | undefined;

  function loadSnapshot() {
    snapshotCache ??= readFile(source, 'utf8')
      .then((raw) => snapshotSchema.parse(JSON.parse(raw)))
      .catch((error) => {
        snapshotCache = undefined;
        throw error;
      });
    return snapshotCache;
  }

  function loadHistory() {
    historyCache ??= readFile(historySource, 'utf8')
      .then((raw) => historySchema.parse(JSON.parse(raw)))
      .catch((error) => {
        historyCache = undefined;
        throw error;
      });
    return historyCache;
  }

  async function loadArchiveJson() {
    return JSON.stringify(encodeUpdatedArchive(await loadHistory()));
  }

  return {
    name: 'benchmark-data',
    configResolved(config) {
      isBuild = config.command === 'build';
    },
    buildStart() {
      snapshotCache = undefined;
      historyCache = undefined;
    },
    watchChange(id) {
      if (id === fileURLToPath(source)) snapshotCache = undefined;
      if (id === fileURLToPath(historySource)) historyCache = undefined;
    },
    configureServer(server) {
      server.middlewares.use('/@changelog-archive.json', async (_req, res, next) => {
        try {
          const json = await loadArchiveJson();
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(json);
        } catch (error) {
          next(error);
        }
      });
    },
    resolveId(id) {
      if (id === 'virtual:subscriptions') return '\0virtual:subscriptions';
      if (id === 'virtual:benchmarks') return moduleId;
      if (id === 'virtual:benchmarks-core') return coreModuleId;
      if (id === 'virtual:benchmarks-efficiency') return efficiencyModuleId;
      if (id === 'virtual:changelog') return historyId;
      if (id === 'virtual:changelog-archive-url') return historyArchiveUrlId;
    },
    async load(id) {
      if (id === '\0virtual:subscriptions') {
        const source = new URL('../src/data/subscriptions.json', import.meta.url);
        this.addWatchFile(fileURLToPath(source));
        const data = subscriptionSchema.parse(JSON.parse(await readFile(source, 'utf8')));
        return `export default JSON.parse(${JSON.stringify(JSON.stringify(data))});`;
      }
      if (id === historyId) {
        this.addWatchFile(fileURLToPath(historySource));
        return summaryChangelogModule(await loadHistory());
      }
      if (id === historyArchiveUrlId) {
        this.addWatchFile(fileURLToPath(historySource));
        if (isBuild) {
          const json = await loadArchiveJson();
          const refId = this.emitFile({
            type: 'asset',
            name: 'changelog-archive.json',
            source: json,
          });
          return `export default import.meta.ROLLUP_FILE_URL_${refId};`;
        }
        return `export default "/@changelog-archive.json";`;
      }
      const roundModel = (m: SnapshotModel): SnapshotModel => {
        const round = (v: number | null) => (v === null || Number.isInteger(v) ? v : Number(v.toPrecision(6)));
        return {
          ...m,
          intelligence: round(m.intelligence),
          cost: round(m.cost),
          costTotal: round(m.costTotal),
          tokens: round(m.tokens),
          tokensTotal: round(m.tokensTotal),
          speed: round(m.speed),
          time: round(m.time),
        };
      };
      if (id === coreModuleId) {
        this.addWatchFile(fileURLToPath(source));
        const snap = await loadSnapshot();
        const defaultSet = new Set(defaultSelected);
        const coreModels = snap.models.filter((model) => defaultSet.has(model.family)).map(roundModel);
        return snapshotModule({ ...snap, models: coreModels });
      }
      if (id === efficiencyModuleId) {
        this.addWatchFile(fileURLToPath(source));
        const snap = await loadSnapshot();
        const recordIds = new Set(
          efficiencySeries(snap.models).flatMap((line) => line.points.map((point) => point.model.id)),
        );
        return snapshotModule(
          { ...snap, models: snap.models.filter((model) => recordIds.has(model.id)).map(roundModel) },
          ['intelligence', 'cost'],
        );
      }
      if (id !== moduleId) return;
      this.addWatchFile(fileURLToPath(source));
      return snapshotModule(await loadSnapshot());
    },
  };
}
