import { describe, expect, it } from 'vitest';
import { followDraftKey, readFollowDraft, writeFollowDraft } from '@/lib/crew/follow-draft';
import { LIMITS } from '@/lib/crew/types';

function memory() {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe('crew follow-up draft', () => {
  it('keys by task and round, so a new round starts empty', () => {
    const s = memory();
    writeFollowDraft(followDraftKey('t1', 0), 'Also fix the footer', s);
    expect(readFollowDraft(followDraftKey('t1', 0), s)).toBe('Also fix the footer');
    expect(readFollowDraft(followDraftKey('t1', 1), s)).toBe('');
    expect(readFollowDraft(followDraftKey('t2', 0), s)).toBe('');
  });

  it('keeps the text as typed, and blank text removes the key', () => {
    const s = memory();
    const k = followDraftKey('t1', 2);
    writeFollowDraft(k, '  two\nlines  ', s);
    expect(readFollowDraft(k, s)).toBe('  two\nlines  ');
    writeFollowDraft(k, '   \n', s);
    expect(s.m.has(k)).toBe(false);
    expect(readFollowDraft(k, s)).toBe('');
  });

  it('never stores or returns more than a prompt', () => {
    const s = memory();
    const k = followDraftKey('t1', 0);
    writeFollowDraft(k, 'x'.repeat(LIMITS.prompt + 50), s);
    expect(s.m.get(k)).toHaveLength(LIMITS.prompt);
    s.m.set(k, 'y'.repeat(LIMITS.prompt + 50));
    expect(readFollowDraft(k, s)).toHaveLength(LIMITS.prompt);
  });

  it('works without storage or when storage throws', () => {
    const k = followDraftKey('t1', 0);
    expect(readFollowDraft(k, null)).toBe('');
    expect(() => writeFollowDraft(k, 'hi', null)).not.toThrow();
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readFollowDraft(k, broken)).toBe('');
    expect(() => writeFollowDraft(k, 'hi', broken)).not.toThrow();
    expect(() => writeFollowDraft(k, '', broken)).not.toThrow();
  });
});
