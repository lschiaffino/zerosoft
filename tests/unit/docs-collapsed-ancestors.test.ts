import { describe, expect, it } from 'vitest';
import { collapsedAncestors, hiddenBlocks } from '@/lib/docs-blocks';
import type { DocsBlock } from '@/lib/docs-types';

const b = (id: string, type: DocsBlock['type'], indent = 0, extra: Partial<DocsBlock> = {}): DocsBlock => ({ id, type, content: id, ...(indent ? { indent } : {}), ...extra });

describe('collapsedAncestors', () => {
  const blocks: DocsBlock[] = [
    b('top', 'toggle', 0, { collapsed: true }),
    b('child', 'paragraph', 1),
    b('inner', 'heading', 1, { toggle: true, level: 2, collapsed: true }),
    b('deep', 'heading', 2, { level: 3 }),
    b('open', 'toggle', 1),
    b('in-open', 'paragraph', 2),
    b('after', 'paragraph', 0),
  ];

  it('da los toggles plegados que esconden al bloque, del más externo al más cercano', () => {
    expect(collapsedAncestors(blocks, 3)).toEqual([0, 2]);
    expect(collapsedAncestors(blocks, 1)).toEqual([0]);
    // Un toggle abierto en el camino no cuenta.
    expect(collapsedAncestors(blocks, 5)).toEqual([0]);
  });

  it('nada para un bloque visible o de primer nivel', () => {
    expect(collapsedAncestors(blocks, 6)).toEqual([]);
    expect(collapsedAncestors(blocks, 0)).toEqual([]);
  });

  it('abrir esos toggles deja visible al bloque', () => {
    for (const i of [1, 3, 5]) {
      const open = new Set(collapsedAncestors(blocks, i));
      const next = blocks.map((x, k) => (open.has(k) ? { ...x, collapsed: false } : x));
      expect(hiddenBlocks(blocks)[i]).toBe(true);
      expect(hiddenBlocks(next)[i]).toBe(false);
    }
  });
});
