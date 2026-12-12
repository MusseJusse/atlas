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
import { vibeModels } from '../src/data/vibes.ts';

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
function encodeSnapshot(models: readonly SnapshotModel[]) {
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
  const rows = [families.index, efforts.index, ids, ...measureFields.map((field) => models.map((model) => model[field]))];
  return [labs.columns, families.columns, efforts.columns, rows] as const;
}

/** Module source that rebuilds `Snapshot['models']` from `encodeSnapshot` output in one pass. */
function snapshotModule(snapshot: BenchmarkSnapshot) {
  const fieldAt = (fields: readonly string[], table: string, row: string) =>
    fields.map((field, column) => `${field}:${table}[${column}][${row}]`);
  const props = [
    'id:c===0?f[0][a]:c===1?f[0][a]+"-"+e[0][b]:c',
    ...fieldAt(familyFields, 'f', 'a'),
    ...flagFields.map((field, column) => `${field}:f[${familyFields.length + column}][a]===1`),
    ...fieldAt(labFields, 'l', 'k'),
    ...fieldAt(effortFields, 'e', 'b'),
    ...measureFields.map((field, column) => `${field}:r[${column + 3}][i]`),
  ];
  return `const [l, f, e, r] = JSON.parse(${JSON.stringify(JSON.stringify(encodeSnapshot(snapshot.models)))});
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
  const encodeValue = (value: string | number | boolean | null) =>
    typeof value === 'string' ? [intern(value)] : value;

  const batches: [string, [number, number, number, [number, unknown, unknown][]][]][] = [];
  for (const batch of history.updates) {
    const updated = batch.changes.filter((change) => change.kind === 'updated');
    if (updated.length === 0) continue;
    batches.push([
      batch.checkedAt,
      updated.map((change) => [
        intern(change.id),
        intern(change.name),
        intern(change.effortLabel),
        change.fields.map((field) => [
          intern(field.field),
          encodeValue(field.before),
          encodeValue(field.after),
        ]),
      ]),
    ]);
  }
  return { s: strings, b: batches };
}

/** Bundle validated data as compact JSON literals that parse fast, and split the changelog archive into its own asset. */
export function benchmarkData(): Plugin {
  const moduleId = '\0virtual:benchmarks';
  const coreModuleId = '\0virtual:benchmarks-core';
  const efficiencyModuleId = '\0virtual:benchmarks-efficiency';
  const vibesModuleId = '\0virtual:benchmarks-vibes';
  const source = new URL('../src/data/benchmarks.json', import.meta.url);
  const historyId = '\0virtual:changelog';
  const historyArchiveUrlId = '\0virtual:changelog-archive-url';
  const historySource = new URL('../src/data/changelog.json', import.meta.url);
  let isBuild = false;

  async function loadSnapshot() {
    return snapshotSchema.parse(JSON.parse(await readFile(source, 'utf8')));
  }

  async function loadArchiveJson() {
    const history = historySchema.parse(JSON.parse(await readFile(historySource, 'utf8')));
    return JSON.stringify(encodeUpdatedArchive(history));
  }

  return {
    name: 'benchmark-data',
    configResolved(config) {
      isBuild = config.command === 'build';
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
      if (id === 'virtual:benchmarks-vibes') return vibesModuleId;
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
        const history = historySchema.parse(JSON.parse(await readFile(historySource, 'utf8')));
        const summary = {
          source: history.source,
          baselineFetchedAt: history.baselineFetchedAt,
          archiveSplit: true,
          updates: history.updates.map((batch) => {
            let added = 0;
            let updated = 0;
            let removed = 0;
            const changes = [];
            for (const change of batch.changes) {
              if (change.kind === 'added') {
                added++;
                changes.push(change);
              } else if (change.kind === 'removed') {
                removed++;
                changes.push(change);
              } else {
                updated++;
              }
            }
            return {
              checkedAt: batch.checkedAt,
              previousFetchedAt: batch.previousFetchedAt,
              fetchedAt: batch.fetchedAt,
              counts: { added, updated, removed },
              changes,
            };
          }),
        };
        return `export default JSON.parse(${JSON.stringify(JSON.stringify(summary))});`;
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
      if (id === coreModuleId) {
        this.addWatchFile(fileURLToPath(source));
        const snap = await loadSnapshot();
        const defaultSet = new Set(defaultSelected);
        const round = (v: number | null) => (v === null || Number.isInteger(v) ? v : Number(v.toPrecision(6)));
        const coreModels = snap.models
          .filter((model) => defaultSet.has(model.family))
          .map((m) => ({
            ...m,
            intelligence: round(m.intelligence),
            cost: round(m.cost),
            costTotal: round(m.costTotal),
            tokens: round(m.tokens),
            tokensTotal: round(m.tokensTotal),
            speed: round(m.speed),
            time: round(m.time),
          }));
        return snapshotModule({ ...snap, models: coreModels });
      }
      if (id === efficiencyModuleId) {
        this.addWatchFile(fileURLToPath(source));
        const snap = await loadSnapshot();
        const recordIds = new Set(
          efficiencySeries(snap.models).flatMap((line) => line.points.map((point) => point.model.id)),
        );
        return snapshotModule({ ...snap, models: snap.models.filter((model) => recordIds.has(model.id)) });
      }
      if (id === vibesModuleId) {
        this.addWatchFile(fileURLToPath(source));
        const snap = await loadSnapshot();
        const vibeSet = new Set(vibeModels.map((entry) => entry.family));
        return snapshotModule({
          ...snap,
          models: snap.models.filter((model) => vibeSet.has(model.family) && model.effort === 'high'),
        });
      }
      if (id !== moduleId) return;
      this.addWatchFile(fileURLToPath(source));
      return snapshotModule(await loadSnapshot());
    },
  };
}
