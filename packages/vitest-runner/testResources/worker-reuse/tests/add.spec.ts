import { expect, it } from 'vitest';
import { add } from '../src/math.js';

it('add should add two numbers', () => {
  expect(add(2, 5)).toBe(7);
});
