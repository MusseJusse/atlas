import type { Model } from '../data/schema';
import { format, metrics, shortName, type Metric } from '../formatModel';
import { formatMultiplier, isPrimaryPeer, resourcesTied, scoreComparison, scoreGapMagnitude, scoresTied } from './insight-peer';
import { shortEffortLabel } from './touch-scrub';

export function priceBasis(model: Model) {
  return model.taskPricing?.basis === 'subscription' ? 'Est.' : 'API';
}

/** Both changes describe the selected model, even when the sheet describes the better alternative. */
export function touchInsight(model: Model, rows: readonly Model[], metric: Metric, subscription: boolean) {
  const comparison = scoreComparison(model, rows, metric);
  if (!comparison) return null;

  const { peer, scoredRows } = comparison;
  const effort = shortEffortLabel(peer.effort, peer.effortLabel);
  const name = peer.family === model.family ? effort
    : isPrimaryPeer(peer, scoredRows, 'intelligence') ? shortName(peer) : `${shortName(peer)} ${effort}`;
  const mixed = metric === 'cost' && subscription && priceBasis(model) !== priceBasis(peer);
  const score = model.intelligence!;
  const peerScore = peer.intelligence!;
  const points = scoresTied(score, peerScore) ? '0'
    : (score > peerScore ? '+' : '−') + scoreGapMagnitude(score, peerScore);

  const value = model[metric]!;
  const reference = peer[metric]!;
  const unit = metric === 'tokensTotal' ? 'tokens' : metric;
  const percent = reference === 0 ? null : Math.round(Math.abs(value - reference) / reference * 100);
  const tied = resourcesTied(value, reference, metric);
  const resource = tied ? `Same ${unit}`
    : percent === 0 ? `≈0% ${unit}`
    : percent === null ? `vs ${format(0, metric)}`
    : reference > 0 && value / reference >= 2 ? `${formatMultiplier(value / reference)} ${unit}`
    : percent === 100 && value > 0 && value < reference ? `>99% less ${unit}`
    : `${value < reference ? '−' : '+'}${percent}% ${unit}`;
  return {
    peer: name,
    peerBasis: mixed ? priceBasis(peer) : undefined,
    score: `${points} pts`,
    resource,
    tone: tied || percent === 0 ? 'same' : (value > reference) === metrics[metric].higherIsBetter ? 'better' : 'worse',
  };
}
