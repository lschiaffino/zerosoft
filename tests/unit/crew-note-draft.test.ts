import { describe, expect, it } from 'vitest';
import { noteDirty } from '@/lib/crew/note-draft';

describe('noteDirty', () => {
  it('a new note with nothing written is clean', () => {
    expect(noteDirty('', null)).toBe(false);
    expect(noteDirty('   \n', undefined)).toBe(false);
  });

  it('a new note with text is dirty', () => {
    expect(noteDirty('Say which Node version.', null)).toBe(true);
  });

  it('an existing note left as it was (or only with extra spaces) is clean', () => {
    expect(noteDirty('Keep it short', 'Keep it short')).toBe(false);
    expect(noteDirty('  Keep it short \n', 'Keep it short')).toBe(false);
  });

  it('an existing note with changed text is dirty', () => {
    expect(noteDirty('Keep it shorter', 'Keep it short')).toBe(true);
  });

  it('clearing an existing note loses nothing on close, so it is clean', () => {
    expect(noteDirty('', 'Keep it short')).toBe(false);
  });
});
