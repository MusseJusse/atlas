import { metrics, type Metric, type ResourceMetric } from './formatModel';

/** Scatter views plot a resource across and Intelligence up. Bar views rank one metric. */
type ViewSpec =
  | { id: string; mode: 'scatter'; metric: ResourceMetric; label: string }
  | { id: string; mode: 'bars'; metric: Metric; label: string; description: string };

// The tokens scatter keeps its original id, so saved tokens-task links still open it.
export const views = [
  { id: 'cost-intelligence', mode: 'scatter', metric: 'cost', label: 'Cost vs intelligence' },
  { id: 'tokens-task', mode: 'scatter', metric: 'tokens', label: 'Tokens vs intelligence' },
  { id: 'time-intelligence', mode: 'scatter', metric: 'time', label: 'Time vs intelligence' },
  { id: 'intelligence', mode: 'bars', metric: 'intelligence', label: metrics.intelligence.label, description: 'Artificial Analysis Intelligence index at each reasoning level. Higher is better.' },
  { id: 'cost-task', mode: 'bars', metric: 'cost', label: metrics.cost.label, description: 'Cost of one Intelligence index task. Lower is better.' },
  { id: 'tokens-ranking', mode: 'bars', metric: 'tokens', label: metrics.tokens.label, description: 'Output tokens used per Intelligence index task. Lower is better.' },
  { id: 'tokens-total', mode: 'bars', metric: 'tokensTotal', label: metrics.tokensTotal.label, description: 'Output tokens used across the full Intelligence index run. Lower is better.' },
  { id: 'time-task', mode: 'bars', metric: 'time', label: metrics.time.label, description: 'Time spent generating output for one Intelligence index task. Lower is better.' },
] as const satisfies readonly ViewSpec[];
export type View = (typeof views)[number];
export type ViewId = View['id'];
export const viewIds = views.map((view) => view.id);

/** The scatter plot, unless the viewport is too cramped to read one. */
export function defaultView(): ViewId {
  const cramped = typeof matchMedia === 'function' && matchMedia('(max-width: 299px), (max-height: 359px)').matches;
  return cramped ? 'intelligence' : 'cost-intelligence';
}
