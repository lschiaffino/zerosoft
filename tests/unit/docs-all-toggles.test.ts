import { describe, expect, it } from 'vitest';
import { allTogglesAction, hiddenBlocks, setAllToggles } from '@/lib/docs-blocks';
import type { DocsBlock } from '@/lib/docs-types';

const b = (id: string, type: DocsBlock['type'], indent = 0, extra: Partial<DocsBlock> = {}): DocsBlock => ({ id, type, content: id, ...(indent ? { indent } : {}), ...extra });

const page = (topCollapsed: boolean, innerCollapsed: boolean): DocsBlock[] => [
  b('top', 'toggle', 0, { collapsed: topCollapsed }),
  b('child', 'paragraph', 1),
  b('inner', 'heading', 1, { toggle: true, level: 2, collapsed: innerCollapsed }),
  b('deep', 'paragraph', 2),
  b('plain-h', 'heading', 0, { level: 2 }),
  b('after', 'paragraph', 0),
];

describe('allTogglesAction', () => {
  it('null when the page has no toggles (a plain heading does not count)', () => {
    expect(allTogglesAction([b('h', 'heading', 0, { level: 1 }), b('p', 'paragraph')])).toBeNull();
    expect(allTogglesAction([])).toBeNull();
  });

  it('expand when any toggle with content is closed, even a nested one', () => {
    expect(allTogglesAction(page(true, false))).toBe('expand');
    expect(allTogglesAction(page(false, true))).toBe('expand');
  });

  it('collapse when every toggle with content is open', () => {
    expect(allTogglesAction(page(false, false))).toBe('collapse');
  });

  it('an empty closed toggle does not keep the action on expand', () => {
    const blocks = [b('empty', 'toggle', 0, { collapsed: true }), b('open', 'toggle', 0), b('kid', 'paragraph', 1)];
    expect(allTogglesAction(blocks)).toBe('collapse');
    // Only empty toggles, all closed: open them, so the shortcut always does something.
    expect(allTogglesAction([b('empty', 'toggle', 0, { collapsed: true })])).toBe('expand');
  });
});

describe('setAllToggles', () => {
  it('collapse all hides every child and leaves other blocks alone', () => {
    const blocks = page(false, false);
    const next = setAllToggles(blocks, true);
    expect(next.filter((x) => x.collapsed).map((x) => x.id)).toEqual(['top', 'inner']);
    expect(hiddenBlocks(next)).toEqual([false, true, true, true, false, false]);
    expect(next[4]).toBe(blocks[4]);
    expect(next[4].collapsed).toBeUndefined();
  });

  it('expand all shows everything', () => {
    const next = setAllToggles(page(true, true), false);
    expect(hiddenBlocks(next).some(Boolean)).toBe(false);
    expect(next.every((x) => !x.collapsed)).toBe(true);
  });

  it('returns the same array when nothing changes (no save)', () => {
    const open = page(false, false);
    expect(setAllToggles(open, false)).toBe(open);
    const none = [b('p', 'paragraph')];
    expect(setAllToggles(none, true)).toBe(none);
  });

  it('round trip: the action applied twice comes back', () => {
    const start = page(false, false);
    const closed = setAllToggles(start, allTogglesAction(start) === 'collapse');
    expect(allTogglesAction(closed)).toBe('expand');
    const reopened = setAllToggles(closed, allTogglesAction(closed) === 'collapse');
    expect(hiddenBlocks(reopened).some(Boolean)).toBe(false);
  });
});
