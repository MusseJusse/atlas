import { registerModelColors } from './model-presentation';

// A family missing here uses its lab's colour, so only list the ones that differ from it.
registerModelColors({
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
});
