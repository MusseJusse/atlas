import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { subscriptionSchema } from '../src/data/subscription-schema.ts';
import { historySchema, modelFields, snapshotSchema, type ChangeHistory } from '../src/data/schema.ts';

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

/** Store field names once and adjacent values together so snapshots parse fast and compress better. */
export function benchmarkData(): Plugin {
  const moduleId = '\0virtual:benchmarks';
  const source = new URL('../src/data/benchmarks.json', import.meta.url);
  const historyId = '\0virtual:changelog';
  const historyArchiveUrlId = '\0virtual:changelog-archive-url';
  const historySource = new URL('../src/data/changelog.json', import.meta.url);
  let isBuild = false;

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
      if (id !== moduleId) return;
      this.addWatchFile(fileURLToPath(source));
      const snapshot = snapshotSchema.parse(JSON.parse(await readFile(source, 'utf8')));
      const columns = modelFields.map((field) => snapshot.models.map((model) => model[field]));
      const props = modelFields.map((field, index) => `${field}:c[${index}][i]`).join(',');
      return `const c = JSON.parse(${JSON.stringify(JSON.stringify(columns))});
const n = c[0].length;
const models = new Array(n);
for (let i = 0; i < n; i++) models[i] = {${props}};
export default {
  fetchedAt: ${JSON.stringify(snapshot.fetchedAt)},
  sourceHash: ${JSON.stringify(snapshot.sourceHash)},
  models,
};`;
    },
  };
}
