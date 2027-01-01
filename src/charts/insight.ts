import type { Model } from '../data/schema';
import { capitalize, format, metrics, shortName, type Metric, type ResourceMetric } from '../formatModel';

/** How the selected model's use of a resource differs from its peer's. */
type Change =
  | { kind: 'same' }
  | { kind: 'less'; percent: string }
  | { kind: 'more'; percent: string }
  | { kind: 'times'; ratio: string }
  /** The peer uses none, so no percentage exists. */
  | { kind: 'more-than-zero' };

/** The visible configuration worth comparing with, and why. */
type Comparison = {
  kind: 'tied-first' | 'first' | 'beaten' | 'cheapest' | 'behind';
  peer: Model;
  /** Score difference from the peer, in points. */
  points: number;
  change: Change;
};

/** Scores show two decimals, so a smaller gap reads as a tie. */
const tie = 0.005;

function compareResource(value: number, reference: number, metric: ResourceMetric): Change {
  if (format(value, metric) === format(reference, metric)) return { kind: 'same' };
  if (reference === 0) return { kind: 'more-than-zero' };
  const ratio = value / reference;
  if (ratio >= 2) return { kind: 'times', ratio: `${ratio >= 10 ? Math.round(ratio) : +ratio.toFixed(1)}×` };
  const percent = Math.abs(ratio - 1) * 100;
  if (percent < 0.5) return { kind: 'same' };
  if (ratio > 1) return { kind: 'more', percent: `${Math.round(percent)}%` };
  return { kind: 'less', percent: value > 0 && percent >= 99.5 ? '>99%' : `${Math.round(percent)}%` };
}

/** Null unless the model and at least one other row are measured on both axes. */
function compareModel(model: Model, rows: readonly Model[], metric: ResourceMetric): Comparison | null {
  const score = model.intelligence;
  const value = model[metric];
  if (score === null || value === null) return null;
  const others = rows
    .filter((row) => row.id !== model.id && row.intelligence !== null && row[metric] !== null)
    .sort((a, b) => b.intelligence! - a.intelligence! || a[metric]! - b[metric]!);
  const leader = others[0];
  if (!leader) return null;
  const against = (kind: Comparison['kind'], peer: Model): Comparison =>
    ({ kind, peer, points: score - peer.intelligence!, change: compareResource(value, peer[metric]!, metric) });

  const lead = score - leader.intelligence!;
  if (lead >= tie) return against('first', leader);
  if (lead > -tie) return against('tied-first', leader);
  // The best model that costs no more and scores no less.
  const better = others.find((row) => row.intelligence! > score - tie && row[metric]! <= value);
  if (better) return against('beaten', better);
  return against(others.every((row) => row[metric]! > value) ? 'cheapest' : 'behind', leader);
}

const words = {
  cost: { at: 'at', noun: 'cost', less: 'lower', more: 'higher', best: 'Lowest cost' },
  time: { at: 'in', noun: 'time', less: 'less', more: 'more', best: 'Fastest' },
  tokens: { at: 'with', noun: 'tokens', less: 'fewer', more: 'more', best: 'Fewest tokens' },
  tokensTotal: { at: 'with', noun: 'total tokens', less: 'fewer', more: 'more', best: 'Fewest total tokens' },
} as const satisfies Record<ResourceMetric, Record<string, string>>;

function resourceNoun(model: Model, metric: ResourceMetric) {
  if (metric !== 'cost' || !model.taskPricing) return words[metric].noun;
  return model.taskPricing.basis === 'subscription' ? 'estimated cost' : 'cost (API fallback)';
}

/** "at 42% lower cost", from the point of view of `model`. */
function changePhrase(change: Change, model: Model, metric: ResourceMetric) {
  const { at, less, more } = words[metric];
  const noun = resourceNoun(model, metric);
  switch (change.kind) {
    case 'same': return `${at} the same ${noun}`;
    case 'less': return `${at} ${change.percent} ${less} ${noun}`;
    case 'more': return `${at} ${change.percent} ${more} ${noun}`;
    case 'times': return `${at} ${change.ratio} the ${noun}`;
    case 'more-than-zero': return `${at} ${format(model[metric], metric)} vs ${format(0, metric)}`;
  }
}

function gap(points: number) {
  const size = Math.abs(points);
  return size.toFixed(size >= 0.05 ? 1 : 2);
}
function gapPhrase(points: number) {
  return gap(points) === '1.0' ? '1.0 point' : `${gap(points)} points`;
}

/** Name the effort only when the family has another configuration that represents it better. */
function peerName(peer: Model, model: Model, rows: readonly Model[], names: { effort: string; qualified: string }) {
  if (peer.family === model.family) return names.effort;
  const best = rows.every((row) => row.family !== peer.family || (row.intelligence ?? 0) <= peer.intelligence!);
  return best ? shortName(peer) : names.qualified;
}

/** For a model with nothing to weigh its value against, such as a missing score. */
function rankText(model: Model, rows: readonly Model[], metric: Metric) {
  const value = model[metric];
  if (value === null) return null;
  const measured = rows.flatMap((row) => row[metric] ?? []);
  const better = measured.filter((other) => (metrics[metric].higherIsBetter ? other > value : other < value));
  return `Ranks #${better.length + 1} of ${measured.length} in this view.`;
}

/** One factual sentence on where the model stands among the visible rows. */
export function modelInsight(model: Model, rows: readonly Model[], metric: Metric): string | null {
  // Intelligence bars have no resource axis, so weigh the score against cost.
  const resource = metric === 'intelligence' ? 'cost' : metric;
  const comparison = compareModel(model, rows, resource);
  if (!comparison) return rows.length === 1 ? 'Only visible model in this view.' : rankText(model, rows, metric);
  const { kind, peer, points, change } = comparison;
  const effort = peer.effort === 'none' ? 'no reasoning' : peer.effortLabel;
  const name = peerName(peer, model, rows, { effort: peer.effort === 'none' ? effort : `${effort} effort`, qualified: `${shortName(peer)} (${effort})` });
  const phrase = changePhrase(change, model, resource);
  // The comparison leaves out rows without a cost, and one of those can hold the top score.
  const outscored = rows.some((row) => row[resource] === null && (row.intelligence ?? -Infinity) > (model.intelligence ?? 0) - tie);
  if (outscored && (kind === 'first' || kind === 'tied-first')) return rankText(model, rows, metric);
  switch (kind) {
    case 'first': return `Highest score — ${gapPhrase(points)} ahead of ${name} ${phrase}.`;
    case 'tied-first': return `Tied for highest score with ${name}, ${phrase}.`;
    case 'cheapest': return `${words[resource].best} in this view — ${gapPhrase(points)} behind ${name}.`;
    case 'behind': return `${gapPhrase(points)} behind ${name} ${phrase}.`;
    case 'beaten': return points > -tie
      ? `Matches ${name} on score ${phrase}.`
      : `${name} scores ${gapPhrase(points)} higher ${changePhrase(compareResource(peer[resource]!, model[resource]!, resource), peer, resource)}.`;
  }
}

const shortEfforts: Partial<Record<string, string>> = { minimal: 'Min', medium: 'Med', xhigh: 'xHigh', persistent: 'Max+' };

/** Up to six levels fit on one line of a 360px phone. */
export function shortEffort({ effort, effortLabel }: Pick<Model, 'effort' | 'effortLabel'>) {
  return shortEfforts[effort] ?? capitalize(effort === 'none' ? 'none' : effortLabel);
}

export function priceBasis(model: Model) {
  return model.taskPricing?.basis === 'subscription' ? 'Est.' : 'API';
}

function changeLabel(change: Change, metric: ResourceMetric) {
  const unit = metric === 'tokensTotal' ? 'tokens' : metric;
  switch (change.kind) {
    case 'same': return { text: `Same ${unit}`, tone: 'same' } as const;
    case 'less': return { text: change.percent === '>99%' ? `>99% less ${unit}` : `−${change.percent} ${unit}`, tone: 'better' } as const;
    case 'more': return { text: `+${change.percent} ${unit}`, tone: 'worse' } as const;
    case 'times': return { text: `${change.ratio} ${unit}`, tone: 'worse' } as const;
    case 'more-than-zero': return { text: `vs ${format(0, metric)}`, tone: 'worse' } as const;
  }
}

/** The same comparison, short enough for the phone dock. */
export function touchInsight(model: Model, rows: readonly Model[], metric: ResourceMetric) {
  const comparison = compareModel(model, rows, metric);
  if (!comparison) return null;
  const { peer, points, change } = comparison;
  const effort = shortEffort(peer);
  const mixedPricing = metric === 'cost' && priceBasis(model) !== priceBasis(peer);
  return {
    peer: peerName(peer, model, rows, { effort, qualified: `${shortName(peer)} ${effort}` }) + (mixedPricing ? ` (${priceBasis(peer)})` : ''),
    score: Math.abs(points) < tie ? '0 pts' : `${points > 0 ? '+' : '−'}${gap(points)} pts`,
    resource: changeLabel(change, metric),
  };
}
