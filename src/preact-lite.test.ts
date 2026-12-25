import { createElement } from 'preact';
import { expect, it } from 'vitest';
import './preact-lite';

it('adds units to a copy, so shared style objects keep their numbers', () => {
  const corner = { right: 360 };
  expect(createElement('div', { style: corner }).props.style).toEqual({ right: '360px' });
  expect(corner).toEqual({ right: 360 });
});
