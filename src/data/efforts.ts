// Sidebar filter groups. Models retain their source effort IDs and labels.
export const efforts = ['none', 'low', 'medium', 'high', 'xhigh', 'max'] as const;

/** Group source efforts for filtering without relabeling model configurations. */
export function effortGroup(effort: string) {
  if (effort === 'minimal') return 'low';
  if (effort === 'default') return 'medium';
  if (effort === 'persistent') return 'max';
  return effort;
}

/** Keep the Max group when there are no other reasoning groups available. */
export function filterReasoning<Row extends { family: string; effort: string }>(rows: Row[], excluded: string[]) {
  const excludedEfforts = new Set(excluded.map(effortGroup));
  const otherReasoningFamilies = new Set(rows
    .filter((row) => effortGroup(row.effort) !== 'max' && row.effort !== 'none')
    .map((row) => row.family));
  return rows.filter((row) => {
    const group = effortGroup(row.effort);
    return !excludedEfforts.has(group) || (group === 'max' && !otherReasoningFamilies.has(row.family));
  });
}
