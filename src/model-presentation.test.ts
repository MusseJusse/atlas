import { expect, it } from 'vitest';
import { defaultSelected } from './model-presentation';
import { curatedSections } from './sidebar-catalogue';

it('shows the default selection in Frontier and Grok in Notable', () => {
  const [frontier, notable] = curatedSections;
  expect(defaultSelected).toContain('claude-sonnet-5-6');
  expect(defaultSelected).toContain('claude-opus-5-6');
  expect(defaultSelected).toContain('gemini-4-neon');
  expect(defaultSelected).toContain('gemini-helium');
  expect(frontier.items.map((item) => item.family)).toEqual(defaultSelected);
  expect(notable.items.map((item) => item.family)).toContain('grok-4-7');
});
