import type { Model } from './data/schema.ts';
import { defaultSelected } from './default-selected.ts';
import { shortName } from './formatModel.ts';

export const frontierFamilies = defaultSelected;
export const notableFamilies = [
  'grok-4-7',
  'glm-5-4',
  'deepseek-v4-1-flash',
  'kimi-k3-1-pro',
  'qwen4-35b-a3b',
  'inkling-2-mini',
  'amazon-ergo',
  'muse-glimmer-1-5',
  'ling-3-3-flash',
];
// Each lab's ramp gives its flagship the most contrast: darkest in light mode, lightest in dark mode.
// The OpenAI graphite stops short of white in dark mode so it doesn't outweigh other labs.
const colors: Record<string, [string, string]> = {
  'gpt-6-3-astra': ['#2c343d', '#c3cbd7'],
  'gpt-6-2-sol': ['#4b5868', '#a9b4c3'],
  'gpt-6-1-terra': ['#637184', '#929eb2'],
  'gpt-6-luna': ['#7e8b9c', '#7d8a9e'],
  'claude-opus-5-6': ['#ae5235', '#df9477'],
  'claude-fable-5-2': ['#903e2b', '#f0b99f'],
  'claude-sonnet-5-6': ['#bd6948', '#cc785c'],
  // Light Haiku is the palest Anthropic step that still keeps mixed label text above 4.5:1.
  'claude-haiku-5-5': ['#bc7857', '#a87a66'],
  'gemini-4-neon': ['#1b6e3c', '#7ddb9f'],
};
export function registerModelColors(extra: Record<string, [string, string]>) {
  Object.assign(colors, extra);
}
const labColors: Record<string, [string, string]> = {
  openai: ['#2c343d', '#c3cbd7'],
  anthropic: ['#ae5235', '#df9477'],
  google: ['#218347', '#56ca80'],
  xai: ['#6d55bd', '#9b94ee'],
  meta: ['#236bbd', '#5ea4ff'],
  kimi: ['#ab3f83', '#ee86c4'],
  zai: ['#8e7318', '#ecd36e'],
  deepseek: ['#157d83', '#52cdd2'],
  xiaomi: ['#b85212', '#ff8b45'],
};
export function modelColorPair(model: Model): [string, string] {
  return colors[model.family] ?? labColors[model.lab] ?? ['#637082', '#a4adb9'];
}
export function modelColor(model: Model) {
  const [light, dark] = modelColorPair(model);
  return `light-dark(${light}, ${dark})`;
}

const compactToken = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Exact names (including picker labels) come before prefixes, then other matches. */
export function searchRank(model: Model, query: string) {
  const compactQuery = compactToken(query);
  if (!compactQuery) return null;
  const name = compactToken(model.name);
  const lab = compactToken(model.labName);
  if (!(name + lab).includes(compactQuery)) return null;
  const label = compactToken(shortName(model));
  if (name === compactQuery || label === compactQuery) return 0;
  if (name.startsWith(compactQuery) || label.startsWith(compactQuery) || lab.startsWith(compactQuery)) return 1;
  return 2;
}

export function matchesSearch(model: Model, query: string) {
  return !query.trim() || searchRank(model, query) !== null;
}
