import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { changeBatchSchema, historySchema, snapshotSchema } from '../src/data/schema.ts';
import { compareSnapshots, describeChanges, fetchSnapshot, upstreamUrl } from './model-updates.ts';

const serialize = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** Validate both outputs before writing either file. A failed check leaves the data untouched. */
export async function refreshBenchmarks({
  snapshotPath = new URL('../src/data/benchmarks.json', import.meta.url),
  historyPath = new URL('../src/data/changelog.json', import.meta.url),
  checkOnly = false,
  fetcher = fetch,
}: {
  snapshotPath?: URL;
  historyPath?: URL;
  checkOnly?: boolean;
  fetcher?: typeof fetch;
} = {}) {
  const checkedAt = new Date().toISOString();
  const previous = snapshotSchema.parse(JSON.parse(await readFile(snapshotPath, 'utf8')));
  const history = historySchema.parse(JSON.parse(await readFile(historyPath, 'utf8')));
  const latestHistory = history.updates[0]?.fetchedAt ?? history.baselineFetchedAt;
  if (latestHistory !== previous.fetchedAt)
    throw new Error('The changelog does not match the current snapshot. Restore both files from Git.');
  const next = await fetchSnapshot(fetcher);
  const batch = compareSnapshots(previous, next, checkedAt);
  if (checkOnly || !batch.changes.length) return batch;

  const validatedBatch = changeBatchSchema.parse(batch);
  const updatedHistory = {
    ...history,
    source: upstreamUrl,
    updates: [validatedBatch, ...history.updates],
  };
  next.models.sort((a, b) => a.id.localeCompare(b.id, 'en'));
  // An interruption between these writes leaves a mismatched pair, which the check above rejects next time.
  await writeFile(snapshotPath, serialize(next));
  await writeFile(historyPath, serialize(updatedHistory));
  return batch;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const batch = await refreshBenchmarks({ checkOnly: process.argv.includes('--check') });
  console.log([...describeChanges(batch), `Checked ${batch.checkedAt}`, `Upstream snapshot: ${batch.fetchedAt}`].join('\n'));
}
