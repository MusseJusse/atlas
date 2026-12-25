import type { Model } from '../data/schema';
import { format, metrics, shortName, type Metric } from '../formatModel';

export type InsightOptions = {
  metric: Metric;
  mode: 'scatter' | 'bars';
  subscription?: boolean;
};

/** Matches the two-decimal Intelligence score shown in ConfigurationDetails and ScatterLegend. */
const SCORE_TIE_EPS = 0.005;

const THRESHOLDS: Partial<Record<Metric, readonly number[]>> = {
  cost: [0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 3, 5, 8, 10, 15, 20, 25, 50, 100],
  time: [30, 60, 120, 180, 300, 600, 900, 1200, 1800, 3600],
  tokens: [5_000, 10_000, 20_000, 25_000, 50_000, 100_000, 200_000, 500_000],
  tokensTotal: [5_000_000, 10_000_000, 25_000_000, 50_000_000, 100_000_000, 250_000_000, 500_000_000],
};

function scoresTied(a: number, b: number) {
  return Math.abs(a - b) < SCORE_TIE_EPS;
}

function formatScoreGap(a: number, b: number) {
  const diff = Math.abs(a - b);
  if (diff >= 0.05) {
    const text = diff.toFixed(1);
    return `${text} ${text === '1.0' ? 'point' : 'points'}`;
  }
  return `${diff.toFixed(2)} points`;
}

function formatMultiplier(ratio: number) {
  return `${ratio >= 10 ? Math.round(ratio) : +ratio.toFixed(1)}×`;
}

function formatPercent(percent: number, value: number) {
  if (value > 0 && percent >= 99.5) return '>99%';
  return `${Math.round(percent)}%`;
}

function effortName(model: Model) {
  return model.effort === 'none' ? 'no reasoning' : `${model.effortLabel} effort`;
}

/** Refer to a peer concisely: effort only within the same family, family name for top configs, or "Name (effort)" otherwise. */
function peerLabel(peer: Model, subject: Model, rows: readonly Model[], rankMetric: Metric): string {
  if (peer.family === subject.family) return effortName(peer);
  const name = shortName(peer);
  const familyRows = rows.filter((row) => row.family === peer.family);
  if (familyRows.length <= 1) return name;
  const higherIsBetter = metrics[rankMetric].higherIsBetter;
  const primary = familyRows.reduce((best, candidate) => {
    const bestVal = best[rankMetric];
    const candVal = candidate[rankMetric];
    if (bestVal != null && candVal != null && bestVal !== candVal) {
      return (candVal > bestVal) === higherIsBetter ? candidate : best;
    }
    return candidate.effortOrder > best.effortOrder ? candidate : best;
  });
  if (primary.id === peer.id) return name;
  return `${name} (${peer.effort === 'none' ? 'no reasoning' : peer.effortLabel})`;
}

function costNoun(model: Model, subscription: boolean) {
  if (!subscription) return 'cost';
  return model.taskPricing?.basis === 'api-fallback' ? 'cost (API fallback)' : 'estimated cost';
}

function zeroPhrase(metric: Metric, model: Model, subscription: boolean) {
  if (metric === 'cost') {
    if (!subscription) return '$0 per task';
    return model.taskPricing?.basis === 'api-fallback' ? '$0 per task (API fallback)' : '$0 est. per task';
  }
  if (metric === 'time') return '0s';
  return metric === 'tokensTotal' ? '0 total tokens' : '0 tokens';
}

function formatThreshold(value: number, metric: Metric, model: Model, subscription: boolean) {
  if (metric === 'cost') {
    const amount = value >= 1 && Number.isInteger(value) ? `$${value}` : `$${value.toFixed(2)}`;
    if (!subscription) return `${amount} per task`;
    return model.taskPricing?.basis === 'api-fallback'
      ? `${amount} per task (API fallback)`
      : `${amount} est. per task`;
  }
  if (metric === 'time') {
    const label = value < 60 ? `${value}s` : value < 3600 ? `${value / 60}m` : `${value / 3600}h`;
    return `${label} per task`;
  }
  const label = value >= 1e6 ? `${value / 1e6}M` : `${value / 1e3}k`;
  return metric === 'tokensTotal' ? `${label} total tokens` : `${label} tokens`;
}

/** Describe how `subjectVal` compares to `peerVal` on a non-intelligence metric. */
function resourceDelta(
  subjectVal: number,
  peerVal: number,
  metric: Metric,
  subject: Model,
  subscription: boolean,
): { relation: 'better' | 'worse' | 'same'; phrase: string } {
  const higherIsBetter = metrics[metric].higherIsBetter;
  const noun = metric === 'cost' ? costNoun(subject, subscription) : '';

  if (Math.abs(subjectVal - peerVal) <= 1e-9 || format(subjectVal, metric) === format(peerVal, metric)) {
    const samePhrase =
      metric === 'cost' ? `at the same ${noun}`
      : metric === 'time' ? 'in the same time'
      : metric === 'tokens' ? 'with the same tokens'
      : metric === 'tokensTotal' ? 'with the same total tokens'
      : 'at the same speed';
    return { relation: 'same', phrase: samePhrase };
  }

  const better = (subjectVal > peerVal) === higherIsBetter;

  if (!higherIsBetter) {
    if (subjectVal === 0 && peerVal > 0) {
      const zero = zeroPhrase(metric, subject, subscription);
      return {
        relation: 'better',
        phrase: metric === 'cost' ? `at ${zero}` : metric === 'time' ? `in ${zero}` : `with ${zero}`,
      };
    }
    if (peerVal === 0 && subjectVal > 0) {
      return {
        relation: 'worse',
        phrase: metric === 'cost' ? `at ${format(subjectVal, 'cost')} vs $0` : `at ${format(subjectVal, metric)} vs 0`,
      };
    }
    if (better) {
      const pct = ((peerVal - subjectVal) / peerVal) * 100;
      if (pct < 0.5) {
        return {
          relation: 'same',
          phrase:
            metric === 'cost' ? `at similar ${noun}`
            : metric === 'time' ? 'in similar time'
            : metric === 'tokens' ? 'with similar tokens'
            : 'with similar total tokens',
        };
      }
      const label = formatPercent(pct, subjectVal);
      return {
        relation: 'better',
        phrase:
          metric === 'cost' ? `at ${label} lower ${noun}`
          : metric === 'time' ? `in ${label} less time`
          : metric === 'tokens' ? `with ${label} fewer tokens`
          : `with ${label} fewer total tokens`,
      };
    }
    const ratio = subjectVal / peerVal;
    if (ratio < 1.005) {
      return {
        relation: 'same',
        phrase:
          metric === 'cost' ? `at similar ${noun}`
          : metric === 'time' ? 'in similar time'
          : metric === 'tokens' ? 'with similar tokens'
          : 'with similar total tokens',
      };
    }
    if (ratio >= 2) {
      const mult = formatMultiplier(ratio);
      return {
        relation: 'worse',
        phrase:
          metric === 'cost' ? `at ${mult} the ${noun}`
          : metric === 'time' ? `in ${mult} the time`
          : metric === 'tokens' ? `with ${mult} the tokens`
          : `with ${mult} the total tokens`,
      };
    }
    const pct = `${Math.round((ratio - 1) * 100)}%`;
    return {
      relation: 'worse',
      phrase:
        metric === 'cost' ? `at ${pct} higher ${noun}`
        : metric === 'time' ? `in ${pct} more time`
        : metric === 'tokens' ? `with ${pct} more tokens`
        : `with ${pct} more total tokens`,
    };
  }

  // Higher-is-better non-intelligence metric (e.g. output speed).
  if (peerVal <= 0 || subjectVal <= 0) {
    return { relation: better ? 'better' : 'worse', phrase: `at ${format(subjectVal, metric)}` };
  }
  if (better) {
    const ratio = subjectVal / peerVal;
    if (ratio < 1.005) return { relation: 'same', phrase: 'at similar speed' };
    return {
      relation: 'better',
      phrase: ratio >= 2 ? `at ${formatMultiplier(ratio)} the speed` : `at ${Math.round((ratio - 1) * 100)}% higher speed`,
    };
  }
  const pct = ((peerVal - subjectVal) / peerVal) * 100;
  if (pct < 0.5) return { relation: 'same', phrase: 'at similar speed' };
  return { relation: 'worse', phrase: `at ${formatPercent(pct, subjectVal)} lower speed` };
}

function bestMetricLabel(metric: Metric, model: Model, subscription: boolean) {
  if (metric === 'cost') {
    if (!subscription) return 'Lowest cost';
    return model.taskPricing?.basis === 'api-fallback' ? 'Lowest cost (API fallback)' : 'Lowest estimated cost';
  }
  if (metric === 'time') return 'Fastest';
  if (metric === 'tokens') return 'Fewest tokens';
  if (metric === 'tokensTotal') return 'Fewest total tokens';
  if (metric === 'speed') return 'Fastest output speed';
  return 'Highest score';
}

/** Find a clean round upper bound under which `model` is strictly the highest-scoring visible configuration. */
function findCleanThreshold(model: Model, rows: readonly Model[], metric: Metric): number | null {
  const ladder = THRESHOLDS[metric];
  const value = model[metric];
  const score = model.intelligence;
  if (!ladder || value == null || value <= 0 || score == null) return null;

  const higherOrTied = rows.filter(
    (row) => row.id !== model.id && row.intelligence != null && row.intelligence >= score - SCORE_TIE_EPS,
  );
  // Needs at least one strictly higher-scoring model; overall #1 gets its own leader insight.
  if (!higherOrTied.some((row) => row.intelligence! >= score + SCORE_TIE_EPS)) return null;
  // Do not claim highest-scoring under a ceiling if a higher-scoring visible model is missing this metric.
  if (higherOrTied.some((row) => row[metric] == null)) return null;

  const nextHigherValue = Math.min(...higherOrTied.map((row) => row[metric]!));
  if (nextHigherValue <= value) return null;

  let best: number | null = null;
  for (const step of ladder) {
    if (
      step > value &&
      step <= nextHigherValue &&
      step <= value * 2.5 &&
      rows.some((row) => row.id !== model.id && row[metric] != null && row[metric]! < step)
    ) {
      best = step;
    }
  }
  return best;
}

function isBetterResource(a: number, b: number, metric: Metric) {
  return metrics[metric].higherIsBetter ? a > b : a < b;
}

function isMeaningfullyBetterResource(candidate: number, subject: number, metric: Metric) {
  if (metrics[metric].higherIsBetter) {
    if (candidate <= subject) return false;
    return subject <= 0 ? candidate > 0 : (candidate - subject) / subject >= 0.01;
  }
  if (candidate >= subject) return false;
  return subject > 0 && (subject - candidate) / subject >= 0.01;
}

function scoreAndResourceInsight(
  model: Model,
  rows: readonly Model[],
  resourceMetric: Metric,
  subscription: boolean,
): string {
  const score = model.intelligence!;
  const value = model[resourceMetric]!;
  const higherIsBetter = metrics[resourceMetric].higherIsBetter;

  const scoredRows = rows.filter((row) => row.intelligence != null && row[resourceMetric] != null);
  if (scoredRows.length <= 1) {
    return resourceMetric === 'cost' && value === 0
      ? `Free (${zeroPhrase('cost', model, subscription)}) — only visible model in this view.`
      : 'Only visible model in this view.';
  }

  const maxScore = Math.max(...scoredRows.map((row) => row.intelligence!));
  const topScorers = scoredRows.filter((row) => scoresTied(row.intelligence!, maxScore));
  const isTopScore = scoresTied(score, maxScore);

  const bestResourceValue = scoredRows.reduce(
    (best, row) => (isBetterResource(row[resourceMetric]!, best, resourceMetric) ? row[resourceMetric]! : best),
    scoredRows[0]![resourceMetric]!,
  );
  const isBestResource = Math.abs(value - bestResourceValue) <= 1e-9;

  // Prefer the best-resource leader (and a peer other than `model` when tied).
  const sortByBestResource = (a: Model, b: Model) =>
    (a[resourceMetric]! - b[resourceMetric]!) * (higherIsBetter ? -1 : 1) || b.intelligence! - a.intelligence!;
  const leader = [...topScorers].sort(sortByBestResource)[0]!;

  // 1. Overall #1 or tied for #1 on Intelligence.
  if (isTopScore) {
    if (topScorers.length > 1) {
      const otherTop = topScorers.filter((row) => row.id !== model.id).sort(sortByBestResource)[0]!;
      const name = peerLabel(otherTop, model, scoredRows, 'intelligence');
      const delta = resourceDelta(value, otherTop[resourceMetric]!, resourceMetric, model, subscription);
      if (resourceMetric === 'cost' && value === 0 && otherTop[resourceMetric]! > 0) {
        return `Tied for highest score, at ${zeroPhrase('cost', model, subscription)}.`;
      }
      if (delta.relation === 'better') {
        return `Tied for highest score, ${delta.phrase} than ${name}.`;
      }
      if (delta.relation === 'worse') {
        return `Tied for highest score with ${name}, ${delta.phrase}.`;
      }
      return `Tied with ${name} for highest score ${delta.phrase}.`;
    }

    if (isBestResource) {
      if (resourceMetric === 'cost' && value === 0) {
        return `Highest score at ${zeroPhrase('cost', model, subscription)}.`;
      }
      const bestLabel = bestMetricLabel(resourceMetric, model, subscription).toLowerCase();
      return resourceMetric === 'tokens' || resourceMetric === 'tokensTotal'
        ? `Highest score with ${bestLabel} in this view.`
        : `Highest score and ${bestLabel} in this view.`;
    }

    const runnerUp = scoredRows
      .filter((row) => row.id !== model.id)
      .toSorted((a, b) => b.intelligence! - a.intelligence! || sortByBestResource(a, b))[0]!;
    const gap = formatScoreGap(score, runnerUp.intelligence!);
    const name = peerLabel(runnerUp, model, scoredRows, 'intelligence');
    const delta = resourceDelta(value, runnerUp[resourceMetric]!, resourceMetric, model, subscription);
    return `Highest score — ${gap} ahead of ${name} ${delta.phrase}.`;
  }

  // 2. Free ($0) models when not #1 overall.
  if (resourceMetric === 'cost' && value === 0) {
    const freeRows = scoredRows.filter((row) => row.cost === 0);
    const bestFree = freeRows.toSorted((a, b) => b.intelligence! - a.intelligence!)[0]!;
    if (bestFree.id !== model.id && bestFree.intelligence! >= score + SCORE_TIE_EPS) {
      const gap = formatScoreGap(bestFree.intelligence!, score);
      const name = peerLabel(bestFree, model, scoredRows, 'intelligence');
      return `${name} scores ${gap} higher, also at ${zeroPhrase('cost', model, subscription)}.`;
    }
    const gap = formatScoreGap(leader.intelligence!, score);
    const name = peerLabel(leader, model, scoredRows, 'intelligence');
    const freeLead = freeRows.length > 1 && bestFree.id === model.id
      ? 'Highest-scoring free model'
      : `Free (${zeroPhrase('cost', model, subscription)})`;
    return `${freeLead} — ${gap} behind ${name}.`;
  }

  // 3. Check for strict Pareto dominance: another visible model matches/beats score AND matches/beats resource.
  const dominators = scoredRows.filter((other) => {
    if (other.id === model.id) return false;
    const scoreAtLeast = other.intelligence! >= score - SCORE_TIE_EPS;
    const resourceAtLeast = higherIsBetter
      ? other[resourceMetric]! >= value - 1e-9
      : other[resourceMetric]! <= value + 1e-9;
    if (!scoreAtLeast || !resourceAtLeast) return false;
    const strictlyBetterScore = other.intelligence! >= score + 0.05;
    const strictlyBetterResource = isMeaningfullyBetterResource(other[resourceMetric]!, value, resourceMetric);
    return strictlyBetterScore || strictlyBetterResource;
  });

  // 4. Best-resource model (lowest cost / fastest / fewest tokens) when not dominated (3+ models so 2-model views show the exact % saving).
  if (isBestResource && dominators.length === 0 && scoredRows.length >= 3) {
    const gap = formatScoreGap(leader.intelligence!, score);
    const name = peerLabel(leader, model, scoredRows, 'intelligence');
    return `${bestMetricLabel(resourceMetric, model, subscription)} in this view — ${gap} behind ${name}.`;
  }

  // 5. Pareto-efficient tradeoff model (not dominated by any visible configuration).
  if (dominators.length === 0) {
    const leaderGap = leader.intelligence! - score;
    const threshold = leaderGap >= 5 ? findCleanThreshold(model, rows, resourceMetric) : null;
    if (threshold !== null) {
      return `Highest-scoring model under ${formatThreshold(threshold, resourceMetric, model, subscription)}.`;
    }
    const gap = formatScoreGap(leader.intelligence!, score);
    const name = peerLabel(leader, model, scoredRows, 'intelligence');
    const delta = resourceDelta(value, leader[resourceMetric]!, resourceMetric, model, subscription);
    return `${gap} behind ${name} ${delta.phrase}.`;
  }

  // 6. Dominated model: if the overall leader itself dominates it, compare directly to the leader.
  const leaderDominates = dominators.some((row) => row.id === leader.id);
  if (leaderDominates) {
    const gap = formatScoreGap(leader.intelligence!, score);
    const name = peerLabel(leader, model, scoredRows, 'intelligence');
    if (resourceMetric === 'cost' && leader.cost === 0 && value > 0) {
      return `${name} scores ${gap} higher at ${zeroPhrase('cost', leader, subscription)}.`;
    }
    const delta = resourceDelta(value, leader[resourceMetric]!, resourceMetric, model, subscription);
    return `${gap} behind ${name} ${delta.phrase}.`;
  }

  // Otherwise highlight the highest-scoring dominator (strictly better on score and/or resource).
  const bestDominator = dominators.toSorted(
    (a, b) => b.intelligence! - a.intelligence! || sortByBestResource(a, b),
  )[0]!;
  const name = peerLabel(bestDominator, model, scoredRows, 'intelligence');
  if (scoresTied(bestDominator.intelligence!, score)) {
    const delta = resourceDelta(value, bestDominator[resourceMetric]!, resourceMetric, model, subscription);
    return `Matches ${name} on score ${delta.phrase}.`;
  }
  const gap = formatScoreGap(bestDominator.intelligence!, score);
  const delta = resourceDelta(bestDominator[resourceMetric]!, value, resourceMetric, bestDominator, subscription);
  return `${name} scores ${gap} higher ${delta.phrase}.`;
}

function singleMetricComparison(
  subjectVal: number,
  peerVal: number,
  metric: Metric,
  subject: Model,
  peerName: string,
  subscription: boolean,
): string | null {
  const higherIsBetter = metrics[metric].higherIsBetter;
  if (subjectVal <= 0 || peerVal <= 0) return null;
  const better = (subjectVal > peerVal) === higherIsBetter;
  if (!higherIsBetter) {
    if (better) {
      const pct = ((peerVal - subjectVal) / peerVal) * 100;
      if (pct < 0.5) return null;
      const label = formatPercent(pct, subjectVal);
      if (metric === 'cost') return `${label} below ${peerName}`;
      if (metric === 'time') return `${label} faster than ${peerName}`;
      return `${label} fewer than ${peerName}`;
    }
    const ratio = subjectVal / peerVal;
    if (ratio < 1.005) return null;
    if (ratio >= 2) {
      const mult = formatMultiplier(ratio);
      if (metric === 'cost') return `${mult} the ${costNoun(subject, subscription)} of ${peerName}`;
      if (metric === 'time') return `${mult} slower than ${peerName}`;
      return metric === 'tokensTotal' ? `${mult} the total tokens of ${peerName}` : `${mult} the tokens of ${peerName}`;
    }
    const pct = `${Math.round((ratio - 1) * 100)}%`;
    if (metric === 'cost') return `${pct} higher ${costNoun(subject, subscription)} than ${peerName}`;
    if (metric === 'time') return `${pct} slower than ${peerName}`;
    return metric === 'tokensTotal' ? `${pct} more total tokens than ${peerName}` : `${pct} more tokens than ${peerName}`;
  }
  if (better) {
    const ratio = subjectVal / peerVal;
    if (ratio < 1.005) return null;
    return ratio >= 2 ? `${formatMultiplier(ratio)} faster than ${peerName}` : `${Math.round((ratio - 1) * 100)}% faster than ${peerName}`;
  }
  const pct = ((peerVal - subjectVal) / peerVal) * 100;
  if (pct < 0.5) return null;
  return `${formatPercent(pct, subjectVal)} slower than ${peerName}`;
}

/** Fallback when only one metric is available (e.g., Intelligence view without cost, or a cost/time view without scores). */
function singleMetricInsight(
  model: Model,
  rows: readonly Model[],
  metric: Metric,
  subscription: boolean,
): string {
  const value = model[metric];
  const valid = rows.filter((row) => row[metric] != null);
  if (value == null || valid.length <= 1) {
    return metric === 'cost' && value === 0
      ? `Free (${zeroPhrase('cost', model, subscription)}) — only visible model in this view.`
      : 'Only visible model in this view.';
  }

  const higherIsBetter = metrics[metric].higherIsBetter;
  const sorted = [...valid].sort((a, b) => (a[metric]! - b[metric]!) * (higherIsBetter ? -1 : 1));
  const best = sorted[0]!;
  const bestVal = best[metric]!;
  const isTied = (a: number, b: number) =>
    metric === 'intelligence'
      ? scoresTied(a, b)
      : Math.abs(a - b) <= 1e-9 || format(a, metric) === format(b, metric);

  const leaders = sorted.filter((row) => isTied(row[metric]!, bestVal));
  const isLeader = isTied(value, bestVal);

  if (metric === 'cost' && value === 0) {
    return leaders.length > 1
      ? `Free (${zeroPhrase('cost', model, subscription)}) — tied for lowest cost.`
      : `Free (${zeroPhrase('cost', model, subscription)}) — lowest cost in this view.`;
  }

  if (isLeader) {
    if (leaders.length > 1) {
      const peer = leaders.find((row) => row.id !== model.id)!;
      const name = peerLabel(peer, model, valid, metric);
      return metric === 'intelligence'
        ? `Tied with ${name} for highest score.`
        : `Tied with ${name} for ${bestMetricLabel(metric, model, subscription).toLowerCase()}.`;
    }
    const runnerUp = sorted.find((row) => row.id !== model.id)!;
    const name = peerLabel(runnerUp, model, valid, metric);
    if (metric === 'intelligence') {
      return `Highest score — ${formatScoreGap(value, runnerUp[metric]!)} ahead of ${name}.`;
    }
    const comparison = singleMetricComparison(value, runnerUp[metric]!, metric, model, name, subscription);
    return comparison
      ? `${bestMetricLabel(metric, model, subscription)} in this view — ${comparison}.`
      : `${bestMetricLabel(metric, model, subscription)} in this view.`;
  }

  const rank = sorted.filter((row) =>
    !isTied(row[metric]!, value) && (higherIsBetter ? row[metric]! > value : row[metric]! < value),
  ).length + 1;
  const name = peerLabel(best, model, valid, metric);

  if (metric === 'intelligence') {
    return `${formatScoreGap(bestVal, value)} behind ${name} (#${rank} of ${valid.length}).`;
  }
  if (metric === 'cost' && bestVal === 0) {
    const paid = sorted.filter((row) => row.cost! > 0);
    if (paid[0]?.id === model.id) return `Cheapest paid model in this view (#${rank} of ${valid.length}).`;
    return `Rank #${rank} of ${valid.length} on ${costNoun(model, subscription)}.`;
  }
  const comparison = singleMetricComparison(value, bestVal, metric, model, name, subscription);
  return comparison
    ? `Rank #${rank} of ${valid.length} — ${comparison}.`
    : `Rank #${rank} of ${valid.length} in this view.`;
}

/**
 * Derive a single, factual observation for `model` within the active visible `rows`.
 * Adapts to the active view mode, metric, cost basis, and missing measurements.
 */
export function modelInsight(
  model: Model,
  rows: readonly Model[],
  { metric, mode, subscription = false }: InsightOptions,
): string | null {
  if (!rows.length) return null;

  if (rows.length === 1) {
    return metric === 'cost' && model.cost === 0
      ? `Free (${zeroPhrase('cost', model, subscription)}) — only visible model in this view.`
      : 'Only visible model in this view.';
  }

  if (mode === 'scatter') {
    if (model.intelligence != null && model[metric] != null) {
      return scoreAndResourceInsight(model, rows, metric, subscription);
    }
    return singleMetricInsight(model, rows, metric, subscription);
  }

  // Bar / ranking views.
  if (metric === 'intelligence') {
    if (model.intelligence == null) return null;
    // Enrich Intelligence rankings with API cost tradeoffs whenever both the model and leader have measured cost.
    const scored = rows.filter((row) => row.intelligence != null);
    const maxScore = Math.max(...scored.map((row) => row.intelligence!));
    const topWithCost = scored.filter((row) => scoresTied(row.intelligence!, maxScore) && row.cost != null);
    const comparableCost = scored.filter((row) => row.cost != null);
    if (model.cost != null && topWithCost.length > 0 && comparableCost.length === scored.length) {
      return scoreAndResourceInsight(model, scored, 'cost', false);
    }
    // Even if some other rows lack cost, still compare model against the leader (or runner-up) when both have cost.
    if (model.cost != null && topWithCost.length > 0) {
      const leader = topWithCost.toSorted((a, b) => a.cost! - b.cost!)[0]!;
      const isTop = scoresTied(model.intelligence, maxScore);
      if (isTop) {
        const runnerUp = scored
          .filter((row) => row.id !== model.id)
          .toSorted((a, b) => b.intelligence! - a.intelligence!)[0];
        if (runnerUp?.cost != null && !scoresTied(runnerUp.intelligence!, maxScore)) {
          const gap = formatScoreGap(model.intelligence, runnerUp.intelligence!);
          const name = peerLabel(runnerUp, model, scored, 'intelligence');
          const delta = resourceDelta(model.cost, runnerUp.cost, 'cost', model, false);
          return `Highest score — ${gap} ahead of ${name} ${delta.phrase}.`;
        }
      } else {
        const gap = formatScoreGap(leader.intelligence!, model.intelligence);
        const name = peerLabel(leader, model, scored, 'intelligence');
        if (model.cost === 0 && leader.cost! > 0) {
          return `Free (${zeroPhrase('cost', model, false)}) — ${gap} behind ${name}.`;
        }
        const delta = resourceDelta(model.cost, leader.cost!, 'cost', model, false);
        return `${gap} behind ${name} ${delta.phrase}.`;
      }
    }
    return singleMetricInsight(model, rows, 'intelligence', false);
  }

  // Resource bar views (cost-task, time-task, tokens-ranking, tokens-total, speed).
  if (model[metric] == null) return null;
  const bothMeasured = rows.filter((row) => row.intelligence != null && row[metric] != null);
  if (model.intelligence != null && bothMeasured.length >= 2) {
    return scoreAndResourceInsight(model, bothMeasured, metric, subscription);
  }
  return singleMetricInsight(model, rows, metric, subscription);
}
