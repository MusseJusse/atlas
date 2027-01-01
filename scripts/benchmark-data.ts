import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import type { z } from 'zod';
import { splitHistory } from '../src/data/changelog.ts';
import { historySchema, modelFields, snapshotSchema } from '../src/data/schema.ts';
import { subscriptionSchema } from '../src/data/subscription-schema.ts';

const dataPath = (name: string) => fileURLToPath(new URL(`../src/data/${name}.json`, import.meta.url));
const archiveName = 'changelog-archive.json';

/** Browsers parse a JSON string faster than the same object literal. */
const jsonModule = (value: unknown) => `export default JSON.parse(${JSON.stringify(JSON.stringify(value))});`;

/** Rows without their keys, and at eight digits, are a quarter smaller to download and half the size to parse. */
function modelModule({ fetchedAt, models }: z.infer<typeof snapshotSchema>) {
  const rows = models.map((model) => modelFields.map((field) => {
    const value = model[field];
    return typeof value === 'number' ? Number(value.toPrecision(8)) : value;
  }));
  const keys = modelFields.join();
  return `export default { fetchedAt: ${JSON.stringify(fetchedAt)}, models: JSON.parse(${JSON.stringify(JSON.stringify(rows))}).map(([${keys}]) => ({ ${keys} })) };`;
}

/** Validate the data files and serve them as virtual modules, with the changelog's archive as a separate asset. */
export function benchmarkData(): Plugin {
  const readJson = async (name: string): Promise<unknown> => JSON.parse(await readFile(dataPath(name), 'utf8'));
  const loadHistory = async () => splitHistory(historySchema.parse(await readJson('changelog')));
  let isBuild = false;
  return {
    name: 'benchmark-data',
    configResolved(config) {
      isBuild = config.command === 'build';
    },
    configureServer(server) {
      server.middlewares.use(`/@${archiveName}`, (_request, response, next) => {
        loadHistory().then(({ archive }) => response.setHeader('Content-Type', 'application/json').end(JSON.stringify(archive)), next);
      });
    },
    resolveId: (id) => (id.startsWith('virtual:') ? `\0${id}` : undefined),
    async load(id) {
      const watched = (name: string) => this.addWatchFile(dataPath(name));
      switch (id) {
        case '\0virtual:benchmarks':
          watched('benchmarks');
          return modelModule(snapshotSchema.parse(await readJson('benchmarks')));
        case '\0virtual:subscriptions':
          watched('subscriptions');
          return jsonModule(subscriptionSchema.parse(await readJson('subscriptions')));
        case '\0virtual:changelog':
          watched('changelog');
          return jsonModule((await loadHistory()).summary);
        case '\0virtual:changelog-archive-url': {
          if (!isBuild) return `export default '/@${archiveName}';`;
          const { archive } = await loadHistory();
          return `export default import.meta.ROLLUP_FILE_URL_${this.emitFile({ type: 'asset', name: archiveName, source: JSON.stringify(archive) })};`;
        }
        default:
          return undefined;
      }
    },
  };
}
