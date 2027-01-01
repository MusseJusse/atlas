// Sidebar filter groups. Models retain their source effort IDs and labels.
export const efforts = ['none', 'low', 'medium', 'high', 'xhigh', 'max'] as const;

const aliases: Partial<Record<string, string>> = { minimal: 'low', default: 'medium', persistent: 'max' };

/** Group source efforts for filtering without relabeling model configurations. */
export function effortGroup(effort: string) {
  return aliases[effort] ?? effort;
}

/** Keep the Max group when a family has no other reasoning level to show. */
export function filterReasoning<Row extends { family: string; effort: string }>(rows: readonly Row[], excluded: readonly string[]) {
  const hidden = new Set(excluded.map(effortGroup));
  const hasOtherLevels = new Set(rows.filter((row) => !['none', 'max'].includes(effortGroup(row.effort))).map((row) => row.family));
  return rows.filter((row) => {
    const group = effortGroup(row.effort);
    return !hidden.has(group) || (group === 'max' && !hasOtherLevels.has(row.family));
  });
}

/** "No reasoning", or the level as the inspector and the phone dock name it. */
export function reasoningLabel(model: { effort: string; effortLabel: string }) {
  return model.effort === 'none' ? 'No reasoning' : `Reasoning: ${model.effortLabel.toLowerCase()}`;
}
