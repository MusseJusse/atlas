import { expect, it } from 'vitest';
import { advantage } from './comparison';

it('reports savings against the larger value and speed gains against the slower model', () => {
  expect(advantage('tokens', 2000, 500)).toEqual({ winner: 1, text: '75% fewer' });
  expect(advantage('cost', 0, 2)).toEqual({ winner: 0, text: '100% less' });
  expect(advantage('speed', 150, 50)).toEqual({ winner: 0, text: '200% faster' });
  expect(advantage('intelligence', 55, 56.25)).toEqual({ winner: 1, text: '1.25 pts' });
});

it('does not pick a winner without two distinguishable measurements', () => {
  expect(advantage('cost', null, 0)).toEqual({ winner: null, text: '' });
  expect(advantage('speed', 50.01, 50.02)).toEqual({ winner: null, text: 'Equal' });
});
