import type { Model } from './data/schema.ts';
import { defaultSelected } from './default-selected.ts';

export { defaultSelected };

export const frontierFamilies = defaultSelected;
export const notableFamilies = [
  'grok-4-7',
  'glm-5-4',
  'deepseek-v4-1-flash-1017',
  'kimi-k3-1-pro',
  'qwen4-35b-a3b',
  'inkling-2-mini',
  'amazon-ergo',
];
// Each lab's ramp gives its flagship the most contrast: darkest in light mode, lightest in dark mode.
const colors: Record<string, [string, string]> = {
  'gpt-6-3-astra': ['#003e49', '#c4fff4'],
  'gpt-6-2-sol': ['#09747d', '#70e3da'],
  'gpt-6-1-terra': ['#238486', '#45bac6'],
  'gpt-6-luna': ['#4a908b', '#70a49b'],
  'claude-opus-5-5': ['#7a3825', '#f2b581'],
  'claude-fable-5-2': ['#401d14', '#ffe1b8'],
  'claude-sonnet-5-5': ['#994c2a', '#df8d53'],
  'claude-haiku-5-5': ['#b16d4c', '#c57b78'],
  'gemini-4-neon': ['#8c367d', '#f0a8de'],
};
export function registerModelColors(extra: Record<string, [string, string]>) {
  Object.assign(colors, extra);
}
const labColors: Record<string, [string, string]> = {
  openai: ['#003e49', '#c4fff4'],
  anthropic: ['#7a3825', '#f2b581'],
  google: ['#8c367d', '#f0a8de'],
  xai: ['#6d55bd', '#9b94ee'],
  meta: ['#236bbd', '#5ea4ff'],
  kimi: ['#ac2546', '#ff8299'],
  zai: ['#8e7318', '#ecd36e'],
  deepseek: ['#3150bb', '#90acff'],
  xiaomi: ['#b95200', '#ffa043'],
};
export function modelColorPair(model: Model): [string, string] {
  return colors[model.family] ?? labColors[model.lab] ?? ['#637082', '#a4adb9'];
}
export function modelColor(model: Model) {
  const [light, dark] = modelColorPair(model);
  return `light-dark(${light}, ${dark})`;
}
export { shortName } from './formatModel.ts';

export function markerShape({ lab }: Model) {
  if (lab === 'anthropic') return 'square';
  if (lab === 'google') return 'diamond';
  return 'circle';
}
