import { z } from 'zod';
import type { TaskPricing } from './subscriptions.ts';

const text = z.string().min(1);
const measurement = z.number().nonnegative().nullable();
export const modelSchema = z.strictObject({
  id: text,
  family: text,
  name: text,
  variant: text,
  lab: text,
  labName: text,
  released: z.iso.date().nullable(),
  open: z.boolean(),
  deprecated: z.boolean(),
  effort: text,
  effortLabel: text,
  effortOrder: z.number().nonnegative(),
  intelligence: z.number().nullable(),
  cost: measurement,
  costTotal: measurement,
  tokens: measurement,
  tokensTotal: measurement,
  speed: measurement,
  time: measurement,
  inputPrice: measurement,
  outputPrice: measurement,
  context: measurement,
});
// The changelog still holds changes to fields that snapshots no longer have.
const historicalField = z.enum([
  ...modelSchema.keyof().options,
  'omniscience',
  'terminalBench40',
  'frontierCode20',
  'codingCost',
  'codingTokens',
  'codingTime',
  'codingTokensTotal',
  'codingCostTotal',
]);
export const snapshotSchema = z
  .object({
    fetchedAt: z.iso.datetime(),
    source: z.url().optional(),
    sourceHash: text.optional(),
    models: z.array(modelSchema).nonempty(),
  })
  .superRefine(({ models }, ctx) => {
    if (new Set(models.map((model) => model.id)).size !== models.length)
      ctx.addIssue({ code: 'custom', message: 'Duplicate model IDs in the snapshot.' });
  });
export type BenchmarkSnapshot = z.infer<typeof snapshotSchema>;
export type SnapshotModel = z.infer<typeof modelSchema>;

const changeValue = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export const changeBatchSchema = z.strictObject({
  checkedAt: z.iso.datetime(),
  previousFetchedAt: z.iso.datetime(),
  fetchedAt: z.iso.datetime(),
  changes: z.array(
    z.strictObject({
      id: text,
      name: text,
      effortLabel: text,
      kind: z.enum(['added', 'updated', 'removed']),
      fields: z.array(
        z.strictObject({
          field: historicalField,
          before: changeValue,
          after: changeValue,
        }),
      ),
    }),
  ),
});
export const historySchema = z.strictObject({
  source: z.url(),
  baselineFetchedAt: z.iso.datetime(),
  updates: z.array(changeBatchSchema),
});

export type ChangeHistory = z.infer<typeof historySchema>;
export type ChangeBatch = ChangeHistory['updates'][number];
export type ModelChange = ChangeBatch['changes'][number];
export type ChangeKind = ModelChange['kind'];
export type FieldChange = ModelChange['fields'][number];

// Only these snapshot fields are used by the app. Keep the original JSON for attribution.
export const modelFields = [
  'id',
  'family',
  'name',
  'lab',
  'labName',
  'released',
  'open',
  'deprecated',
  'effort',
  'effortLabel',
  'effortOrder',
  'intelligence',
  'cost',
  'inputPrice',
  'outputPrice',
  'tokens',
  'tokensTotal',
  'time',
] as const satisfies readonly (keyof SnapshotModel)[];

export type Model = Pick<SnapshotModel, (typeof modelFields)[number]> & {
  taskPricing?: TaskPricing;
  /** Not measured on snapshot rows. */
  speed?: number | null;
};
export type Snapshot = Pick<BenchmarkSnapshot, 'fetchedAt'> & { models: Model[] };
