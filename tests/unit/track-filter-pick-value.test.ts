import { describe, expect, it } from 'vitest';
import { pickFilterValue } from '@/lib/track-filter';

describe('pickFilterValue', () => {
  it('a plain pick adds a value that is not there', () => {
    expect(pickFilterValue(['urgent'], 'high', false)).toEqual(['urgent', 'high']);
  });

  it('a plain pick removes a value that is there', () => {
    expect(pickFilterValue(['urgent', 'high'], 'urgent', false)).toEqual(['high']);
    expect(pickFilterValue(['urgent'], 'urgent', false)).toEqual([]);
  });

  it('an Alt pick keeps only that value', () => {
    expect(pickFilterValue(['urgent', 'high'], 'low', true)).toEqual(['low']);
    expect(pickFilterValue([], 'low', true)).toEqual(['low']);
  });

  it('an Alt pick on a value that is already the only one keeps it', () => {
    expect(pickFilterValue(['low'], 'low', true)).toEqual(['low']);
    expect(pickFilterValue(['low', 'high'], 'low', true)).toEqual(['low']);
  });

  it('does not change the array it gets', () => {
    const values = ['urgent'];
    pickFilterValue(values, 'high', false);
    pickFilterValue(values, 'high', true);
    expect(values).toEqual(['urgent']);
  });
});
