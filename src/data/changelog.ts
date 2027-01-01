import type { ChangeBatch, ChangeHistory, FieldChange, ModelChange } from './schema.ts';

const timingFields = ['speed', 'time', 'codingTime'];
/** Speeds and times drift on almost every sync, so the changelog hides them unless asked. */
export function isTimingField({ field }: FieldChange) {
  return timingFields.includes(field);
}

/** Count a model once per kind, even if several reasoning efforts changed. */
export function countChanges(changes: readonly ModelChange[]) {
  const count = (matches: (change: ModelChange) => boolean) => new Set(changes.filter(matches).map((change) => change.name)).size;
  return {
    added: count(({ kind }) => kind === 'added'),
    removed: count(({ kind }) => kind === 'removed'),
    updated: count(({ kind }) => kind === 'updated'),
    /** Models with an update other than timing. */
    nonTiming: count(({ kind, fields }) => kind === 'updated' && fields.some((field) => !isTimingField(field))),
  };
}

/** The bundled history. `counts` cover every change, but `updated` entries are in the archive, which downloads on demand. */
export type ChangeSummary = Omit<ChangeHistory, 'updates'> & {
  updates: (Pick<ChangeBatch, 'checkedAt' | 'changes'> & { counts: ReturnType<typeof countChanges> })[];
};

/** Updated models as JSON. Each batch refers to `models` by index, since the same few hundred recur in every one. */
export type Archive = {
  models: Pick<ModelChange, 'id' | 'name' | 'effortLabel'>[];
  batches: Record<string, [model: number, fields: [FieldChange['field'], FieldChange['before'], FieldChange['after']][]][]>;
};

/** One batch's updated models. */
export function archivedChanges({ models, batches }: Archive, checkedAt: string): ModelChange[] {
  return (batches[checkedAt] ?? []).map(([model, fields]) => ({
    ...models[model]!,
    kind: 'updated',
    fields: fields.map(([field, before, after]) => ({ field, before, after })),
  }));
}

/** Whole numbers stay exact. The rest keep five significant digits, or whole cents for totals, or eight digits when five would hide the change. Null when even eight show none. */
function rounded({ field, before, after }: FieldChange): [FieldChange['field'], FieldChange['before'], FieldChange['after']] | null {
  const isTotal = field === 'costTotal' || field === 'codingCostTotal';
  const round = (value: FieldChange['before'], digits: number) => {
    if (typeof value !== 'number' || Number.isInteger(value)) return value;
    return +(isTotal && digits === 5 ? value.toFixed(2) : value.toPrecision(digits));
  };
  const digits = [5, 8].find((digits) => round(before, digits) !== round(after, digits));
  return digits ? [field, round(before, digits), round(after, digits)] : null;
}

/** Split the stored history into the bundled summary and the archive. */
export function splitHistory(history: ChangeHistory): { summary: ChangeSummary; archive: Archive } {
  const models = new Map<string, number>();
  const batches = history.updates.map(({ checkedAt, changes }) => {
    const updated = changes.flatMap(({ kind, id, name, effortLabel, fields }) => {
      const kept = fields.flatMap((field) => { const pair = rounded(field); return pair ? [pair] : []; });
      if (kind !== 'updated' || !kept.length) return [];
      const key = JSON.stringify({ id, name, effortLabel });
      const model = models.get(key) ?? models.size;
      models.set(key, model);
      return [[model, kept] satisfies Archive['batches'][string][number]];
    });
    return [checkedAt, updated] as const;
  });
  const archive: Archive = { models: [...models.keys()].map((key) => JSON.parse(key)), batches: Object.fromEntries(batches) };
  const updates = history.updates.map(({ checkedAt, changes }) => {
    const listed = changes.filter((change) => change.kind !== 'updated');
    return { checkedAt, changes: listed, counts: countChanges([...listed, ...archivedChanges(archive, checkedAt)]) };
  });
  return { summary: { ...history, updates }, archive };
}
