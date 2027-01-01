import type { Model } from './data/schema.ts';
import { shortName } from './formatModel.ts';

/** Listed second in the model picker, after the default models. */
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
/** Labs whose best model is worth naming on a phone chart. */
export const notableLabs = new Set(['openai', 'anthropic', 'google']);

type ColorPair = readonly [light: string, dark: string];
const labColors: Partial<Record<string, ColorPair>> = {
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
// A family missing here uses its lab's colour, so only list the ones that differ from it.
// Each lab's ramp gives its flagship the most contrast: darkest in light mode, lightest in dark mode.
// The OpenAI graphite stops short of white in dark mode so it doesn't outweigh other labs.
const familyColors: Partial<Record<string, ColorPair>> = {
  'gpt-6-2-sol': ['#4b5868', '#a9b4c3'],
  'gpt-6-1-terra': ['#637184', '#929eb2'],
  'gpt-6-luna': ['#7e8b9c', '#7d8a9e'],
  'claude-fable-5-2': ['#903e2b', '#f0b99f'],
  'claude-sonnet-5-6': ['#bd6948', '#cc785c'],
  // Light Haiku is the palest Anthropic step that still keeps mixed label text above 4.5:1.
  'claude-haiku-5-5': ['#bc7857', '#a87a66'],
  'gemini-4-neon': ['#1b6e3c', '#7ddb9f'],
  'gpt-6-1-sol': ['#4b5868', '#a9b4c3'],
  'claude-sonnet-5-5': ['#bd6948', '#cc785c'],
  'claude-fable-5-1': ['#903e2b', '#f0b99f'],
  'gemini-4-carbon': ['#2c8b4f', '#52bd7a'],
  'gemini-4-hydrogen': ['#3d9e62', '#3b9a5f'],
  'gemini-3-8-flash': ['#247a3c', '#34a853'],
  'muse-wonder-full': ['#1d5aa8', '#4b96ff'],
  'muse-wonder': ['#3f7fc8', '#94c4ff'],
  'glm-5-3-flash': ['#7c6b2e', '#b9a453'],
  'deepseek-v4-1-flash': ['#216b70', '#33979c'],
};

const colorPair = (model: Model): ColorPair => familyColors[model.family] ?? labColors[model.lab] ?? ['#637082', '#a4adb9'];

export function modelColor(model: Model) {
  const [light, dark] = colorPair(model);
  return `light-dark(${light}, ${dark})`;
}

/** WCAG relative luminance of a hex colour laid over a panel. */
function luminance(color: string, panel: string, opacity: number) {
  return [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
    const [over, under] = [color, panel].map((hex) => Number.parseInt(hex.slice(index * 2 + 1, index * 2 + 3), 16) / 255);
    const channel = over! * opacity + under! * (1 - opacity);
    return sum + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  }, 0);
}

/** White or ink, whichever reads better on the model's colour at this opacity. */
export function labelColor(model: Model, opacity: number) {
  const on = (color: string, panel: string) => (luminance(color, panel, opacity) < 0.213 ? '#ffffff' : '#17213a');
  const [light, dark] = colorPair(model);
  return `light-dark(${on(light, '#ffffff')}, ${on(dark, '#1b273b')})`;
}

/** The model's colour, darkened enough to read as text. */
export function textColor(model: Model) {
  return `color-mix(in srgb, ${modelColor(model)} 80%, var(--fg))`;
}

const compactToken = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** 0 for an exact name, 1 for a prefix, 2 for any other match, null for none. Punctuation never matters. */
export function searchRank(model: Model, query: string) {
  const wanted = compactToken(query);
  const names = [model.name, shortName(model), model.labName].map(compactToken);
  if (!wanted || !names.some((name) => name.includes(wanted))) return null;
  if (names.slice(0, 2).includes(wanted)) return 0;
  return names.some((name) => name.startsWith(wanted)) ? 1 : 2;
}
