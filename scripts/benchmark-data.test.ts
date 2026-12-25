import { readFile } from 'node:fs/promises';
import { build } from 'vite';
import { afterEach, expect, it, vi } from 'vitest';
import snapshot from '../src/data/benchmarks.json';
import history from '../src/data/changelog.json';
import { decodeChangelogArchive } from '../src/data/changelog';
import { snapshotSchema, type FieldChange, type Model, type ModelChange } from '../src/data/schema';
import { efficiencySeries } from '../src/efficiency-data';
import { defaultSelected } from '../src/default-selected';
import { benchmarkData } from './benchmark-data';

vi.mock('node:fs/promises', () => ({ readFile: vi.fn() }));
afterEach(() => vi.resetAllMocks());

/** Build one virtual module and return its emitted files. */
async function bundle(input: string) {
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    plugins: [benchmarkData()],
    build: { write: false, rollupOptions: { input, preserveEntrySignatures: 'strict' } },
  });
  if (Array.isArray(result) || !('output' in result)) throw new Error('Expected a single bundle.');
  return result.output;
}

it('rejects invalid bundled snapshots at the build boundary', async () => {
  vi.mocked(readFile).mockResolvedValue(JSON.stringify({ ...snapshot, models: [] }));
  await expect(bundle('virtual:benchmarks')).rejects.toThrow();
});

it('rejects invalid bundled history at the build boundary', async () => {
  vi.mocked(readFile).mockResolvedValue(JSON.stringify({ ...history, updates: [{ changes: [] }] }));
  await expect(bundle('virtual:changelog')).rejects.toThrow();
});

it('emits validated history as data without the runtime validator', async () => {
  vi.mocked(readFile).mockResolvedValue(JSON.stringify(history));
  const output = await bundle('virtual:changelog');
  const chunk = output.find((entry) => entry.type === 'chunk');
  expect(chunk?.moduleIds).toEqual(['\0virtual:changelog']);
  expect(chunk?.code).toContain(history.baselineFetchedAt);
});

it('bundles only the default families and the efficiency records, rounded to six digits', async () => {
  vi.mocked(readFile).mockResolvedValue(JSON.stringify(snapshot));
  const { models } = snapshotSchema.parse(snapshot);
  const records = new Set(efficiencySeries(models).flatMap((line) => line.points.map((point) => point.model)));
  for (const [virtualId, expected] of [
    ['virtual:benchmarks-core', models.filter((model) => defaultSelected.includes(model.family))],
    ['virtual:benchmarks-efficiency', models.filter((model) => records.has(model))],
  ] as const) {
    const output = await bundle(virtualId);
    const code = output.find((entry) => entry.type === 'chunk')!.code;
    const { default: bundled } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
    const summary = bundled.models.map(({ id, cost }: Model) => ({ id, cost }));
    expect(summary).toEqual(
      expected.map(({ id, cost }) => ({ id, cost: cost === null ? null : Number(cost.toPrecision(6)) })),
    );
  }
});

it('keeps every updated value when the changelog archive is encoded and decoded', async () => {
  const change = (id: string, fields: FieldChange[]): ModelChange => ({
    id,
    name: `Name ${id}`,
    effortLabel: 'High',
    kind: 'updated',
    fields,
  });
  const batches = [
    [
      change('a', [
        { field: 'cost', before: 1.25, after: null },
        { field: 'lab', before: 'x', after: 'y' },
      ]),
      change('b', [{ field: 'open', before: false, after: true }]),
    ],
    [change('a', [{ field: 'speed', before: 100.001, after: 100.002 }])],
  ];
  const updates = batches.map((changes, index) => ({ ...history.updates[index]!, changes }));
  vi.mocked(readFile).mockResolvedValue(JSON.stringify({ ...history, updates }));
  const output = await bundle('virtual:changelog-archive-url');
  const asset = output.find((entry) => entry.type === 'asset')!;
  expect(Object.values(decodeChangelogArchive(JSON.parse(String(asset.source))))).toEqual(batches);
});
