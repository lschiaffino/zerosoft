import { describe, expect, it } from 'vitest';
import { blockIndent, replaceRange } from '@/lib/docs-blocks';
import type { DocsBlock } from '@/lib/docs-types';

const b = (id: string, indent = 0, extra: Partial<DocsBlock> = {}): DocsBlock => ({ id, type: 'paragraph', content: id, ...(indent ? { indent } : {}), ...extra });
const ids = (list: DocsBlock[]) => list.map((x) => x.id);

describe('replaceRange (paste over selected blocks)', () => {
  const page = [b('a'), b('t', 0, { type: 'toggle' }), b('t1', 1), b('t2', 2), b('c'), b('d')];

  it('replaces the selected blocks with the pasted ones, in place', () => {
    const res = replaceRange(page, 4, 5, [b('x'), b('y')]);
    expect(res && ids(res.blocks)).toEqual(['a', 't', 't1', 't2', 'x', 'y']);
    expect(res && [res.start, res.end]).toEqual([4, 5]);
  });

  it('a selected toggle goes with its children, as copy, cut and delete do', () => {
    const res = replaceRange(page, 1, 1, [b('x')]);
    expect(res && ids(res.blocks)).toEqual(['a', 'x', 'c', 'd']);
    expect(res && [res.start, res.end]).toEqual([1, 1]);
  });

  it('pasted blocks keep their own nesting, on top of the level of the first selected block', () => {
    const res = replaceRange(page, 2, 2, [b('x'), b('x1', 1)]);
    expect(res && ids(res.blocks)).toEqual(['a', 't', 'x', 'x1', 'c', 'd']);
    expect(res && res.blocks.map(blockIndent)).toEqual([0, 0, 1, 2, 0, 0]);
  });

  it('the selection can be the whole page', () => {
    const res = replaceRange(page, 0, page.length - 1, [b('only')]);
    expect(res && ids(res.blocks)).toEqual(['only']);
  });

  it('nothing pasted changes nothing', () => {
    expect(replaceRange(page, 0, 1, [])).toBeNull();
    expect(replaceRange([], 0, 0, [b('x')])).toBeNull();
  });

  it('does not touch the original array', () => {
    const copy = page.map((x) => ({ ...x }));
    replaceRange(page, 0, 3, [b('x')]);
    expect(page).toEqual(copy);
  });
});
