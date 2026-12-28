import { describe, expect, it } from 'vitest';
import { moveAt } from '@/lib/hiring/order';

describe('hiring moveAt', () => {
  it('moves an item up or down one place', () => {
    expect(moveAt(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveAt(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
  });

  it('leaves the list as it was at the edges and for bad indexes', () => {
    expect(moveAt(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(moveAt(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
    expect(moveAt(['a', 'b'], 5, -1)).toEqual(['a', 'b']);
    expect(moveAt(['a', 'b'], -1, 1)).toEqual(['a', 'b']);
    expect(moveAt([], 0, 1)).toEqual([]);
  });

  it('never mutates the input', () => {
    const list = Object.freeze(['a', 'b', 'c']);
    const out = moveAt(list, 1, 1);
    expect(out).toEqual(['a', 'c', 'b']);
    expect(list).toEqual(['a', 'b', 'c']);
    expect(out).not.toBe(list);
  });
});
