export { durationTicks } from '../scales';

/** Count configurations whose markers overlap at the current scale. Never move their coordinates. */
export function overlappingConfigurations(points: readonly { id: string; x: number }[]) {
  const sorted = points.toSorted((a, b) => a.x - b.x);
  const overlapping = new Set<string>();
  for (let index = 1; index < sorted.length; index++) {
    const previous = sorted[index - 1]!;
    const current = sorted[index]!;
    if (current.x - previous.x < 10) {
      overlapping.add(previous.id);
      overlapping.add(current.id);
    }
  }
  return overlapping.size;
}
