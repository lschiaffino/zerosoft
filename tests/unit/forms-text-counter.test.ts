import { describe, expect, it } from 'vitest';
import { textCounter, textLimit } from '@/lib/forms/text-counter';

describe('textLimit', () => {
  it('only applies to text questions with a positive max', () => {
    expect(textLimit({ type: 'short_text', max: 140 })).toBe(140);
    expect(textLimit({ type: 'long_text', max: 500 })).toBe(500);
    expect(textLimit({ type: 'short_text' })).toBeNull();
    expect(textLimit({ type: 'short_text', max: 0 })).toBeNull();
    expect(textLimit({ type: 'short_text', max: -5 })).toBeNull();
    expect(textLimit({ type: 'number', max: 10 })).toBeNull();
    expect(textLimit({ type: 'multi_choice', max: 3 })).toBeNull();
  });

  it('caps at the engine limits and floors fractions', () => {
    expect(textLimit({ type: 'short_text', max: 5000 })).toBe(1000);
    expect(textLimit({ type: 'long_text', max: 50000 })).toBe(10000);
    expect(textLimit({ type: 'short_text', max: 12.7 })).toBe(12);
  });
});

describe('textCounter', () => {
  it('counts down and flags the last stretch', () => {
    expect(textCounter(0, 50)).toEqual({ remaining: 50, near: false });
    expect(textCounter(39, 50)).toEqual({ remaining: 11, near: false });
    expect(textCounter(40, 50)).toEqual({ remaining: 10, near: true });
    expect(textCounter(60, 50)).toEqual({ remaining: 0, near: true });
  });

  it('uses 10% of large limits as the threshold', () => {
    expect(textCounter(899, 1000).near).toBe(false);
    expect(textCounter(900, 1000).near).toBe(true);
  });
});
