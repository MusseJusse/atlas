import type { Model } from './data/schema.ts';

export const frontierFamilies = [
  'gpt-6-3-astra',
  'gpt-6-2-sol',
  'gpt-6-1-terra',
  'gpt-6-luna',
  'claude-haiku-5-5',
  'claude-sonnet-5-5',
  'claude-opus-5-5',
  'claude-fable-5-2',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-hydrogen',
  'grok-4-7',
  'muse-wonder-full',
];
export const notableFamilies = [
  'glm-5-4',
  'deepseek-v4-1-flash-1017',
  'kimi-k3-1-pro',
  'qwen4-35b-a3b',
  'inkling-2-mini',
  'amazon-ergo',
];
// These Frontier models load unselected.
const defaultOff = new Set([
  'gemini-4-carbon',
  'gemini-4-hydrogen',
  'grok-4-7',
  'muse-wonder-full',
]);
export const defaultSelected = frontierFamilies.filter((id) => !defaultOff.has(id));
// Each lab's ramp gives its flagship the most contrast: darkest in light mode, lightest in dark mode.
// The OpenAI graphite stops short of white in dark mode so it doesn't outweigh other labs.
const colors: Record<string, [string, string]> = {
  'gpt-6-3-astra': ['#2c343d', '#c3cbd7'],
  'gpt-6-2-sol': ['#4b5868', '#a9b4c3'],
  'gpt-6-1-terra': ['#637184', '#929eb2'],
  'gpt-6-luna': ['#7e8b9c', '#7d8a9e'],
  'claude-opus-5-5': ['#ae5235', '#df9477'],
  'claude-fable-5-2': ['#903e2b', '#f0b99f'],
  'claude-sonnet-5-5': ['#bd6948', '#cc785c'],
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
/** Drops the "Claude " prefix that chart labels never show. Takes any named record, such as a changelog entry. */
export function shortName({ name }: { name: string }) {
  // "Claude 4.5 Haiku" keeps its prefix, so a short name never starts with a number that reads as a value.
  return name.replace(/^Claude (?=[A-Za-z])/, '');
}
