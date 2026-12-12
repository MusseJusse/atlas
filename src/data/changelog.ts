import type { ChangeBatch, ChangeHistory, FieldChange, ModelChange } from './schema';

export type { ChangeKind, FieldChange, ModelChange, ChangeBatch, ChangeHistory } from './schema';

export type ChangeCounts = { added: number; updated: number; removed: number };
export type SummaryChangeBatch = ChangeBatch & { counts?: ChangeCounts };
export type SummaryChangeHistory = Omit<ChangeHistory, 'updates'> & {
  updates: SummaryChangeBatch[];
  /** True when `updated` entries live in the lazily fetched changelog archive asset. */
  archiveSplit?: boolean;
};
export type ChangelogArchive = Record<string, ModelChange[]>;

export type EncodedChangelogArchive = {
  s: string[];
  m: [number, number, number][];
  t: [string, number][];
  r: [number[], number[], number[], unknown[], unknown[]];
};

export function decodeChangelogArchive(raw: EncodedChangelogArchive): ChangelogArchive {
  const { s, m, t, r } = raw;
  const [mCol, fCount, fCol, bCol, aCol] = r;
  const val = (v: unknown) => (Array.isArray(v) ? s[v[0] as number]! : v) as FieldChange['before'];
  const archive: ChangelogArchive = Object.create(null);
  let rowIdx = 0;
  let fieldIdx = 0;
  for (let i = 0; i < t.length; i++) {
    const [checkedAt, count] = t[i]!;
    const out = new Array<ModelChange>(count);
    for (let j = 0; j < count; j++) {
      const tuple = m[mCol[rowIdx]!]!;
      const numFields = fCount[rowIdx]!;
      rowIdx++;
      const fields = new Array<FieldChange>(numFields);
      for (let k = 0; k < numFields; k++) {
        fields[k] = {
          field: s[fCol[fieldIdx]!] as FieldChange['field'],
          before: val(bCol[fieldIdx]),
          after: val(aCol[fieldIdx]),
        };
        fieldIdx++;
      }
      out[j] = { id: s[tuple[0]]!, name: s[tuple[1]]!, effortLabel: s[tuple[2]]!, kind: 'updated', fields };
    }
    archive[checkedAt] = out;
  }
  return archive;
}

export const fieldLabels = {
  id: 'Model ID',
  family: 'Model family',
  name: 'Name',
  variant: 'Variant',
  lab: 'Lab ID',
  labName: 'Lab',
  released: 'Release date',
  open: 'Open weights',
  deprecated: 'Deprecated',
  effort: 'Reasoning ID',
  effortLabel: 'Reasoning',
  effortOrder: 'Reasoning order',
  intelligence: 'Intelligence index',
  omniscience: 'AA-Omniscience',
  terminalBench40: 'Terminal-Bench 4.0',
  frontierCode20: 'FrontierCode 2.0',
  codingCost: 'Coding cost per task',
  codingTokens: 'Coding tokens per task',
  codingTime: 'Coding time per task',
  codingTokensTotal: 'Coding total tokens',
  codingCostTotal: 'Coding total cost',
  cost: 'Cost per task',
  costTotal: 'Total cost',
  tokens: 'Tokens per task',
  tokensTotal: 'Total tokens',
  speed: 'Output speed',
  time: 'Time per task',
  inputPrice: 'Input price per 1M tokens',
  outputPrice: 'Output price per 1M tokens',
  context: 'Context tokens',
} as const satisfies Record<FieldChange['field'], string>;
