import type { ChangeBatch, ChangeHistory, FieldChange, ModelChange } from './schema';

export type { ChangeKind, FieldChange, ModelChange, ChangeBatch, ChangeHistory } from './schema';

export type ChangeCounts = { added: number; updated: number; removed: number };
export type SummaryChangeBatch = ChangeBatch & { counts?: ChangeCounts };
export type SummaryChangeHistory = Omit<ChangeHistory, 'updates'> & {
  updates: SummaryChangeBatch[];
  /** True when `updated` entries live in the lazily loaded `virtual:changelog-archive` chunk. */
  archiveSplit?: boolean;
};
export type ChangelogArchive = Record<string, ModelChange[]>;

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
