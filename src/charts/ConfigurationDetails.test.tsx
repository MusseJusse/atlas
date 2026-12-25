import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { models, type Model } from '../models';
import { formatModelValue } from '../formatModel';
import { speedEndpoints } from '../data/speed-endpoints';
import type { Metric } from '../chart-definitions';
import { ConfigurationDetails } from './ConfigurationDetails';

// Fix formatting inputs so upstream benchmark changes do not alter these UI assertions.
const sol: Model = { ...models[0]!, id: 'sol', family: 'gpt-6-1-sol', name: 'GPT-6.1 Sol', lab: 'openai', labName: 'OpenAI',
  effort: 'xhigh', effortLabel: 'xhigh', cost: 0.393, intelligence: 50, tokens: 9000, tokensTotal: 5000000 };

function render(model: Model, metric: Metric = 'cost') {
  return renderToStaticMarkup(
    <ConfigurationDetails
      model={model}
      metric={metric}
      pinned
      onClose={() => {}}
    />,
  );
}

it('shows the full model identity and accessible measurement labels', () => {
  const opus = { ...sol, name: 'Claude Opus 5.5', lab: 'anthropic', labName: 'Anthropic' };
  const markup = render(opus);
  expect(markup).toContain(opus.name);
  expect(markup).toContain('src="/logos/anthropic.svg"');
  for (const label of ['Intelligence index', 'Cost per task', 'Total tokens'])
    expect(markup).toContain(label);

  const solMarkup = render(sol);
  expect(solMarkup).toContain('$0.393');
  expect(solMarkup).toContain('Artificial Analysis');
});

it('shows missing values as unavailable and preserves the estimate marker and source', () => {
  const endpoint = {
    ...speedEndpoints[0]!, time: 39.2,
    timeEstimate: { baselineModelId: 'gpt-6-1-sol-high', baselineTokens: 13200, baselineFetchedAt: '2026-12-18T00:00:00Z' },
  };
  const markup = render(endpoint, 'time');
  expect(markup).toContain('Not measured');
  expect(markup).toContain('~39s');
  expect(markup).toContain(endpoint.speedSource.url);
  expect(markup).toContain('Local time estimate');
});

it('shows the active chart metric and supporting values without duplicate rows', () => {
  const totalTokens = render(sol, 'tokensTotal');
  expect(totalTokens).toContain('Total tokens');
  expect(totalTokens).toContain(formatModelValue(sol, 'tokensTotal'));
  expect(totalTokens.match(/<dt /g)).toHaveLength(3);
  for (const metric of ['cost', 'intelligence'] as const) {
    const markup = render(sol, metric);
    expect(markup.match(/<dt /g)).toHaveLength(3);
    expect(markup.match(/Cost per task/g)).toHaveLength(1);
  }
});

it('shows the agent configuration, coding score and agent cost with the correct source', () => {
  const agentRow: Model = {
    ...sol,
    codingScore: 54.1,
    cost: 1.5,
    codingAgent: {
      name: 'Codex',
      configuration: 'Codex - GPT-6.1 Sol (max)',
      source: 'https://artificialanalysis.ai/agents/coding-agents',
    },
  };
  const markup = render(agentRow);
  expect(markup).toContain('Codex - GPT-6.1 Sol (max)');
  expect(markup).toContain('Coding Agent Index v2.0');
  expect(markup).toContain('54.1');
  expect(markup).toContain('$1.50');
  expect(markup).toContain('href="https://artificialanalysis.ai/agents/coding-agents"');
  expect(markup).not.toContain('Intelligence index');
  expect(markup).not.toContain('Total tokens');
  expect(markup.match(/<dt /g)).toHaveLength(2);
});

it('shows Cyber scores and costs with the evaluation source and fallback settings', () => {
  const cyberRow: Model = {
    ...sol,
    effortLabel: 'Max, Default Fallback',
    cyberScore: 28.7,
    cost: 9.75,
    cyber: {
      configuration: 'Claude Opus 5.5 (Max, Default Fallback)',
      trustedAccess: false,
      source: 'https://artificialanalysis.ai/evaluations/artificial-analysis-cyber-index',
    },
  };
  const markup = render(cyberRow);
  expect(markup).toContain('Max, Default Fallback');
  expect(markup).toContain('Cyber Index');
  expect(markup).toContain('28.7');
  expect(markup).toContain('$9.75');
  expect(markup).toContain('href="https://artificialanalysis.ai/evaluations/artificial-analysis-cyber-index"');
  expect(markup).not.toContain('Intelligence index');
  expect(markup.match(/<dt /g)).toHaveLength(2);
});

it('distinguishes subscription estimates and API fallbacks with provenance', async () => {
  // Loading the module registers the capture date that the card prints.
  await import('../data/subscriptions');
  const markup = render({ ...sol, taskPricing: {
    basis: 'subscription', apiCost: 0.8, plan: 'ChatGPT Pro 10x', feeUsd: 100, confidence: 'high',
    dataDate: '2026-11-01', ratio: 0.5, resetBoost: 1,
  } });
  expect(markup).toContain('Estimated subscription cost per task');
  expect(markup).toContain('Measured API cost per task');
  expect(markup).toContain('External coding token mix');
  expect(markup).toContain('ChatGPT Pro 10x');
  const fallback = render({ ...sol, taskPricing: { basis: 'api-fallback', reason: 'No subscription estimate for this model.' } });
  expect(fallback).toContain('API fallback');
  expect(fallback).not.toContain('Estimated subscription cost per task');
  expect(render(sol)).toContain('Cost per task (API)');
});
