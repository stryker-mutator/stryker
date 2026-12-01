import { expect, it } from 'vitest';
import { increment } from '../src/counter.js';

it('counter should start at zero', () => {
  expect(increment()).toBe(1);
});
