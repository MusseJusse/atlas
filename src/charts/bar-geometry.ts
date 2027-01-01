import type { Model } from '../data/schema';
import { formatModelValue, shortName, type Metric } from '../formatModel';
import { barDomain, durationTicks, linearScale, roundTicks } from '../scales';
import type { Settings } from '../settings';
import type { MeasuredRow } from './scatter-geometry';

/** One group per model, or per configuration when ungrouped. Groups sort by their better or worse end. */
export function barGroups(rows: readonly MeasuredRow[], grouped: boolean, order: 'asc' | 'desc', by: 'minimum' | 'maximum') {
  return [...Map.groupBy(rows, (row) => (grouped ? row.family : row.id))]
    .map(([id, list]) => ({
      id,
      rows: list.toSorted((a, b) => a.effortOrder - b.effortOrder),
      minimum: Math.min(...list.map((row) => row.value)),
      maximum: Math.max(...list.map((row) => row.value)),
    }))
    .sort((a, b) => (order === 'desc' ? b[by] - a[by] : a[by] - b[by]));
}
type Group = ReturnType<typeof barGroups>[number];

/** Rough width of a 13px model name. */
function nameWidth(name: string) {
  return Array.from(name).reduce((sum, char) => sum + ('., ilj()'.includes(char) ? 4 : '-Ifrt'.includes(char) ? 5 : 'MWmw…'.includes(char) ? 11 : /[A-Z0-9]/.test(char) ? 8.4 : 7), 0);
}
/** Rough width of an 11px value, whose digits all share one width. */
const valueWidth = (value: string) => Array.from(value).reduce((sum, char) => sum + (char === '.' ? 3 : char === 'm' || char === 'M' ? 9.3 : 6.6), 0);
/** The " (API)" that follows the name of a model without a subscription price. */
export const isApiFallback = ({ taskPricing }: Model, metric: Metric) => metric === 'cost' && taskPricing?.basis === 'api-fallback';

export const captionAngle = 40;
const radians = (captionAngle * Math.PI) / 180;

function shorten(name: string, limit: number) {
  if (nameWidth(name) <= limit) return name;
  let end = name.length;
  while (end > 1 && nameWidth(`${name.slice(0, end)}…`) > limit) end--;
  return `${name.slice(0, end).trimEnd()}…`;
}

/** Split a name in two at the space nearest its middle. */
function splitName(name: string) {
  const spaces = [...name.matchAll(/ /g)].map((match) => match.index);
  const [middle] = spaces.sort((a, b) => Math.abs(a - name.length / 2) - Math.abs(b - name.length / 2));
  return middle === undefined ? [name] : [name.slice(0, middle), name.slice(middle + 1)];
}

/** Bar prices keep cents and scores keep a decimal, so neighbours share precision. */
function valueLabel(row: MeasuredRow, metric: Metric) {
  return formatModelValue(row, metric, metric === 'cost' ? row.value < 0.001 : metric !== 'intelligence');
}

/** Stack a model's levels from zero outward. Values are endpoints, so each segment starts where the last one ended. */
function stack(rows: readonly MeasuredRow[]) {
  const starts = new Map<string, number>();
  for (const side of [rows.filter((row) => row.value >= 0), rows.filter((row) => row.value < 0)]) {
    let end = 0;
    for (const row of side.sort((a, b) => Math.abs(a.value) - Math.abs(b.value) || a.effortOrder - b.effortOrder)) {
      starts.set(row.id, end);
      end = row.value;
    }
  }
  return starts;
}

type Bar = { row: MeasuredRow; x: number; width: number; from: number; value: string };
type Label = { x: number; y: number; width: number };

/**
 * Where each bar's value goes, by row ID. A value wider than its bar slides over a shorter neighbour or moves up a
 * line. One with no free spot is left out, and stays in the bar's details.
 */
function placeValues(bars: readonly Bar[], { left, right, bottom, y }: { left: number; right: number; bottom: number; y: (value: number) => number }) {
  const placed = new Map<string, Label>();
  const columns = bars.map((bar) => ({ start: bar.x, end: bar.x + bar.width, top: Math.min(y(bar.row.value), y(0)), bottom: Math.max(y(bar.row.value), y(0)) }));
  const free = (label: Label) => label.y >= 31 && label.y <= bottom + 3
    && ![...placed.values()].some((other) => Math.abs(other.x - label.x) < (other.width + label.width) / 2 + 1 && Math.abs(other.y - label.y) < 17)
    && !columns.some((column) => column.start < label.x + label.width / 2 + 1 && column.end > label.x - label.width / 2 - 1 && column.top < label.y + 3 && column.bottom > label.y - 9);
  // The longest bars go first. They block their neighbours anyway.
  for (const bar of bars.toSorted((a, b) => Math.abs(b.row.value) - Math.abs(a.row.value))) {
    if (!bar.value) continue;
    const width = valueWidth(bar.value);
    const center = bar.x + bar.width / 2;
    const overhang = Math.max(0, (width - bar.width) / 2);
    const end = y(bar.row.value) + (bar.row.value < 0 ? 16 : -8);
    const spot = [end, end + (bar.row.value < 0 ? 17 : -17)]
      .flatMap((labelY) => [center, center - overhang, center + overhang].map((x) => ({ x: Math.max(left + width / 2, Math.min(right - width / 2, x)), y: labelY, width })))
      .find(free);
    if (spot) placed.set(bar.row.id, spot);
  }
  return placed;
}

export function barGeometry(
  rows: readonly MeasuredRow[],
  { metric, width: available, height, bars, sort }: { metric: Metric; width: number; height: number; bars: Settings['bars']; sort: 'asc' | 'desc' },
) {
  const combined = bars === 'combined';
  const groups = barGroups(rows, bars !== 'separate', sort, 'maximum');
  const left = available < 600 ? 46 : 64;
  const top = 30;
  // Levels share a column when combined. Otherwise a group is at least three bars wide, so its name has room.
  const shares = (group: Group) => (combined ? 1 : Math.max(3, group.rows.length));
  const totalShares = groups.reduce((total, group) => total + shares(group), 0);
  // The plot scrolls sideways rather than let any group's bars get thinner than 5px.
  const minShare = combined ? 44 : Math.max(...groups.map((group) => Math.max(32, group.rows.length * 9 + 16) / shares(group)));
  const width = Math.max(available, Math.ceil(totalShares * minShare + left + 18));
  const right = width - 18;

  const names = groups.map((group) => shortName(group.rows[0]!));
  const share = (right - left) / totalShares;
  const room = (group: Group) => share * shares(group) - 6;
  const lines = names.map((name, index) => (nameWidth(name) <= room(groups[index]!) ? [name] : splitName(name)));
  const diagonal = groups.some((group, index) => lines[index]!.some((line) => nameWidth(line) > room(group)));
  // Negative value labels sit between the bars and the names.
  const labelSpace = rows.some((row) => row.value < 0) ? 42 : 0;
  // Slanted names give up length before the plot drops below 100px.
  const nameLimit = Math.max(0, Math.min(200, (height - 188 - labelSpace) / Math.sin(radians)));
  const suffixes = groups.map((group) => (isApiFallback(group.rows[0]!, metric) ? 32 : 0));
  const captions = diagonal ? names.map((name, index) => [shorten(name, nameLimit - suffixes[index]!)]) : lines;
  const slanted = diagonal ? captions.map(([name], index) => nameWidth(name!) + suffixes[index]!) : [0];
  const bottom = Math.max(top + labelSpace + 100, height - Math.max(96, 58 + Math.sin(radians) * Math.max(...slanted)));
  // Slanted names reach left of their group, so start far enough in for the first few to clear the axis.
  let before = 0;
  const inset = Math.max(0, ...slanted.map((length, index) => {
    const center = before + (share * shares(groups[index]!)) / 2;
    before += share * shares(groups[index]!);
    return diagonal ? Math.cos(radians) * length + 12 - center : 0;
  }));

  const domain = barDomain(rows.map((row) => row.value), 0.15);
  const y = linearScale(domain, [bottom - labelSpace, top]);
  let start = left + inset;
  const positioned = groups.map((group, index) => {
    const groupWidth = ((right - left - inset) * shares(group)) / totalShares;
    const center = start + groupWidth / 2;
    start += groupWidth;
    const count = combined ? 1 : group.rows.length;
    const gap = Math.min(4, groupWidth * 0.025);
    const barWidth = combined ? Math.min(74, groupWidth * 0.8) : Math.max(1, Math.min(38, (groupWidth - 16) / count - gap));
    const first = center - (count * (barWidth + gap) - gap) / 2;
    const starts = combined ? stack(group.rows) : null;
    const longest = group.rows.findLast((row) => Math.abs(row.value) === Math.max(group.maximum, -group.minimum));
    return {
      ...group, center, barWidth, caption: captions[index]!, columnX: first,
      bars: group.rows.map((row, level): Bar => ({
        row,
        x: first + (combined ? 0 : level * (barWidth + gap)),
        width: barWidth,
        from: starts?.get(row.id) ?? 0,
        value: barWidth > 6 && (!combined || row === longest) ? valueLabel(row, metric) : '',
      })),
    };
  });
  const ticks = metric === 'time' ? durationTicks(domain[1]) : roundTicks(domain, 4);
  const labels = placeValues(positioned.flatMap((group) => group.bars), { left, right, bottom, y });
  return { left, right, top, bottom, width, height, y, ticks, diagonal, labels, groups: positioned };
}
export type BarGeometry = ReturnType<typeof barGeometry>;
