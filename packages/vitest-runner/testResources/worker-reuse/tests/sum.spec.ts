import { expect, it } from 'vitest';
import { sum } from '../src/math.js';

it('sum should sum up to n', () => {
  expect(sum(3)).toBe(6);
});
