import { describe, expect, it } from 'vitest';
import type { DocsBlock } from '@/lib/docs-types';
import { restorableIds, restoreBlock, restoredView } from '@/lib/docs-restore-block';

const p = (id: string, content: string, indent?: number): DocsBlock => ({ id, type: 'paragraph', content, ...(indent ? { indent } : {}) });
const ids = (bs: DocsBlock[] | null) => bs?.map((b) => `${b.id}${b.indent ? `@${b.indent}` : ''}`).join(' ');

describe('restoreBlock', () => {
  it('brings back the old text of a changed block and leaves the rest as it is now', () => {
    const version = [p('a', 'old A'), p('b', 'old B')];
    const current = [p('a', 'new A'), p('b', 'new B'), p('c', 'C')];
    const out = restoreBlock(current, version, 'a');
    expect(out?.map((b) => b.content)).toEqual(['old A', 'new B', 'C']);
  });

  it('keeps the indent the changed block has now', () => {
    const version = [p('t', 'T'), p('a', 'old')];
    const current = [p('t', 'T'), p('a', 'new', 1)];
    expect(restoreBlock(current, version, 'a')?.[1]).toEqual(p('a', 'old', 1));
  });

  it('returns null when the block is the same as now or not in the version', () => {
    const version = [p('a', 'A')];
    expect(restoreBlock([p('a', 'A')], version, 'a')).toBeNull();
    expect(restoreBlock([p('a', 'A')], version, 'zz')).toBeNull();
  });

  it('puts a removed block back after the block that came before it', () => {
    const version = [p('a', 'A'), p('x', 'X'), p('b', 'B')];
    const current = [p('b', 'B'), p('a', 'A')];
    expect(ids(restoreBlock(current, version, 'x'))).toBe('b a x');
  });

  it('puts a removed first block at the top', () => {
    const version = [p('x', 'X'), p('a', 'A')];
    expect(ids(restoreBlock([p('a', 'A')], version, 'x'))).toBe('x a');
  });

  it('does not take the children of the block above', () => {
    const version = [p('t', 'T'), p('x', 'X')];
    const current = [{ ...p('t', 'T'), type: 'toggle' as const }, p('c1', 'child', 1), p('c2', 'child', 2), p('d', 'D')];
    expect(ids(restoreBlock(current, version, 'x'))).toBe('t c1@1 c2@2 x d');
  });

  it('brings back the removed children with it, not the ones still on the page', () => {
    const version = [p('a', 'A'), { ...p('x', 'X'), type: 'toggle' as const }, p('k1', 'K1', 1), p('k2', 'K2', 1), p('b', 'B')];
    const current = [p('a', 'A'), p('k2', 'K2'), p('b', 'B')];
    expect(ids(restoreBlock(current, version, 'x'))).toBe('a x k1@1 k2 b');
  });

  it('lowers the indent when the block above is no longer its parent', () => {
    const version = [p('a', 'A'), p('t', 'T'), p('x', 'X', 2), p('y', 'Y', 3)];
    const current = [p('a', 'A')];
    expect(ids(restoreBlock(current, version, 'x'))).toBe('a x@1 y@2');
  });
});

describe('restorableIds', () => {
  it('leaves out synced blocks with their shared content, and columns', () => {
    const version: DocsBlock[] = [
      p('a', 'A'),
      { id: 's', type: 'synced', content: '', synced_id: 'sx' },
      p('s1', 'shared', 1),
      { id: 'cols', type: 'columns', content: '' },
      { id: 'col', type: 'column', content: '', indent: 1 },
      p('in', 'in a column', 2),
    ];
    expect([...restorableIds(version)]).toEqual(['a', 'in']);
    expect(restoreBlock([p('a', 'A')], version, 's1')).toBeNull();
    expect(restoreBlock([p('a', 'A')], version, 'col')).toBeNull();
  });
});

describe('restoredView', () => {
  const from = [p('a', 'A')];
  const to = [p('a', 'A'), p('x', 'X')];
  const painted = [p('a', 'A'), p('x', 'X')];

  it('shows the restored page until the editor paints it', () => {
    expect(restoredView({ from, to, seen: null }, from)).toEqual({ after: to, note: true });
    expect(restoredView({ from, to, seen: null }, null)).toEqual({ after: to, note: true });
    expect(restoredView({ from, to, seen: null }, painted)).toEqual({ after: painted, note: true });
  });

  it('keeps the note while the page is what the editor painted', () => {
    expect(restoredView({ from, to, seen: painted }, painted)).toEqual({ after: painted, note: true });
  });

  it('after undo (the old page comes back) compares with the live page and drops the note', () => {
    expect(restoredView({ from, to, seen: painted }, from)).toEqual({ after: from, note: false });
    const edited = [p('a', 'A2'), p('x', 'X')];
    expect(restoredView({ from, to, seen: painted }, edited)).toEqual({ after: edited, note: false });
  });

  it('without a restore it is just the live page', () => {
    expect(restoredView(null, from)).toEqual({ after: from, note: false });
  });
});
