import { describe, expect, it } from 'vitest';
import { readerTrail } from '@/lib/docs-reader-trail';

const root = { id: 'root', title: 'Wiki' };
const mid = { id: 'mid', title: 'Equipo' };
const page = { id: 'pg', title: 'Guía' };

describe('readerTrail', () => {
  it('lists the ancestors the reader sees, with links, and the page last without one', () => {
    const visible = new Map([
      ['root', 'Wiki'],
      ['mid', 'Equipo'],
    ]);
    expect(readerTrail([root, mid, page], page, visible, 'es', 'Sin título')).toEqual([
      { id: 'root', title: 'Wiki', href: '/es/app/docs/root' },
      { id: 'mid', title: 'Equipo', href: '/es/app/docs/mid' },
      { id: 'pg', title: 'Guía' },
    ]);
  });

  it('leaves out an ancestor the reader cannot see: no title and no id', () => {
    const visible = new Map([['mid', 'Equipo']]);
    const trail = readerTrail([{ id: 'secret', title: 'Adquisición' }, mid, page], page, visible, 'en', 'Untitled');
    expect(trail.map((t) => t.id)).toEqual(['mid', 'pg']);
    expect(JSON.stringify(trail)).not.toContain('Adquisición');
    expect(JSON.stringify(trail)).not.toContain('secret');
  });

  it('a guest with no ancestors gets only the page itself', () => {
    expect(readerTrail([], page, new Map(), 'pt', 'Sem título')).toEqual([{ id: 'pg', title: 'Guía' }]);
  });

  it('uses the current title from the tree and falls back to untitled', () => {
    const visible = new Map([['root', 'Wiki nueva']]);
    expect(readerTrail([root], { id: 'pg', title: '' }, visible, 'en', 'Untitled')).toEqual([
      { id: 'root', title: 'Wiki nueva', href: '/en/app/docs/root' },
      { id: 'pg', title: 'Untitled' },
    ]);
  });
});
