import { describe, expect, it } from 'vitest';
import { gridColumns, resolvePinned } from './layout';

describe('layout', () => {
  it('picks a sensible column count', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 9, 10].map(gridColumns)).toEqual([1, 1, 2, 2, 2, 3, 3, 3, 4]);
  });
  it('drops the pin when the participant left', () => {
    expect(resolvePinned('a', ['a', 'b'])).toBe('a');
    expect(resolvePinned('c', ['a', 'b'])).toBeNull();
    expect(resolvePinned(null, ['a'])).toBeNull();
  });
});
