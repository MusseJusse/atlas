import type { Model } from '../data/schema';
import { format, metrics, type Metric } from '../formatModel';

/** Matches the two-decimal Intelligence score shown in ConfigurationDetails and ScatterLegend. */
export const SCORE_TIE_EPS = 0.005;

export function scoresTied(a: number, b: number) {
  return Math.abs(a - b) < SCORE_TIE_EPS;
}

/** Don't report a difference that disappears at the displayed precision. */
export function resourcesTied(a: number, b: number, metric: Metric) {
  return Math.abs(a - b) <= 1e-9 || format(a, metric) === format(b, metric);
}

export function scoreGapMagnitude(a: number, b: number) {
  const gap = Math.abs(a - b);
  return gap.toFixed(gap >= 0.05 ? 1 : 2);
}

export function formatMultiplier(ratio: number) {
  return `${ratio >= 10 ? Math.round(ratio) : +ratio.toFixed(1)}×`;
}

/** The leading configuration represents its family without an effort suffix. */
export function isPrimaryPeer(peer: Model, rows: readonly Model[], rankMetric: Metric) {
  const familyRows = rows.filter((row) => row.family === peer.family);
  if (familyRows.length <= 1) return true;
  const higherIsBetter = metrics[rankMetric].higherIsBetter;
  const primary = familyRows.reduce((best, candidate) => {
    const bestVal = best[rankMetric];
    const candVal = candidate[rankMetric];
    if (bestVal != null && candVal != null && bestVal !== candVal) {
      return (candVal > bestVal) === higherIsBetter ? candidate : best;
    }
    return candidate.effortOrder > best.effortOrder ? candidate : best;
  });
  return primary.id === peer.id;
}

function isMeaningfullyBetterResource(candidate: number, subject: number, metric: Metric) {
  if (metrics[metric].higherIsBetter) {
    if (candidate <= subject) return false;
    return subject <= 0 ? candidate > 0 : (candidate - subject) / subject >= 0.01;
  }
  if (candidate >= subject) return false;
  return subject > 0 && (subject - candidate) / subject >= 0.01;
}

/**
 * Pick the same reference configuration for the compact dock and the full insight.
 * Only configurations measured on both axes can participate.
 */
export function scoreComparison(model: Model, rows: readonly Model[], resourceMetric: Metric) {
  const score = model.intelligence;
  const value = model[resourceMetric];
  if (score == null || value == null) return null;

  const scoredRows = rows.filter((row) => row.intelligence != null && row[resourceMetric] != null);
  if (scoredRows.length < 2 || !scoredRows.some((row) => row.id === model.id)) return null;
  const others = scoredRows.filter((row) => row.id !== model.id);

  const higherIsBetter = metrics[resourceMetric].higherIsBetter;
  const sortByBestResource = (a: Model, b: Model) =>
    (a[resourceMetric]! - b[resourceMetric]!) * (higherIsBetter ? -1 : 1) || b.intelligence! - a.intelligence!;
  const sortByScore = (a: Model, b: Model) => b.intelligence! - a.intelligence! || sortByBestResource(a, b);
  const maxScore = Math.max(score, ...others.map((row) => row.intelligence!));
  const topPeers = others.filter((row) => scoresTied(row.intelligence!, maxScore)).sort(sortByBestResource);

  if (scoresTied(score, maxScore)) {
    if (topPeers.length) return { kind: 'tie', peer: topPeers[0]!, scoredRows } as const;
    return { kind: 'leader', peer: others.sort(sortByScore)[0]!, scoredRows } as const;
  }

  const leader = topPeers[0]!;
  if (resourceMetric === 'cost' && value === 0) {
    const freeRows = scoredRows.filter((row) => row.cost === 0);
    const bestFree = freeRows.sort(sortByScore)[0]!;
    if (bestFree.intelligence! >= score + SCORE_TIE_EPS) {
      return { kind: 'freePeer', peer: bestFree, scoredRows } as const;
    }
    const best = freeRows.length > 1 && bestFree.id === model.id;
    return { kind: 'free', peer: leader, scoredRows, best } as const;
  }

  // Check for strict Pareto dominance: another visible model matches/beats score AND matches/beats resource.
  const dominators = others.filter((other) => {
    const scoreAtLeast = other.intelligence! >= score - SCORE_TIE_EPS;
    const resourceAtLeast = higherIsBetter
      ? other[resourceMetric]! >= value - 1e-9
      : other[resourceMetric]! <= value + 1e-9;
    if (!scoreAtLeast || !resourceAtLeast) return false;
    const strictlyBetterScore = other.intelligence! >= score + 0.05;
    const strictlyBetterResource = isMeaningfullyBetterResource(other[resourceMetric]!, value, resourceMetric);
    return strictlyBetterScore || strictlyBetterResource;
  });

  if (!dominators.length) return { kind: 'tradeoff', peer: leader, scoredRows } as const;
  if (dominators.includes(leader)) return { kind: 'behind', peer: leader, scoredRows } as const;
  return { kind: 'dominated', peer: dominators.sort(sortByScore)[0]!, scoredRows } as const;
}
