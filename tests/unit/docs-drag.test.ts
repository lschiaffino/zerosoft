import { describe, expect, it } from 'vitest';
import { DOCS_PAGE_DRAG_TYPE, encodePageDrag, isPageDrag, parsePageDrag } from '@/lib/docs-drag';
import { pageLinkHtml, withSubpageBlock } from '@/lib/docs-page-links';
import { docPageUpdateSchema } from '@/lib/docs-schema';
import type { DocsBlock } from '@/lib/docs-types';

const ID = '3f2b8c1e-9a4d-4c2e-8b7a-1d2e3f4a5b6c';
const FROM = 'a1b2c3d4-0000-4c2e-8b7a-1d2e3f4a5b6c';

describe('Docs: arrastrar una página a otra página abierta', () => {
  it('lo que viaja se lee igual del otro lado y lo raro se descarta', () => {
    const raw = encodePageDrag({ id: ID, from: FROM, title: 'Guía' });
    expect(parsePageDrag(raw)).toEqual({ id: ID, from: FROM, title: 'Guía' });
    expect(parsePageDrag(encodePageDrag({ id: ID, from: null, title: 'x'.repeat(900) }))?.title).toHaveLength(500);
    expect(parsePageDrag('{"id":"../etc"}')).toBeNull();
    expect(parsePageDrag('{"id":"' + ID + '","from":"<b>"}')).toEqual({ id: ID, from: null, title: '' });
    expect(parsePageDrag('no es json')).toBeNull();
    expect(parsePageDrag('')).toBeNull();
    expect(isPageDrag(['text/plain', DOCS_PAGE_DRAG_TYPE])).toBe(true);
    expect(isPageDrag(['Files'])).toBe(false);
    expect(isPageDrag(null)).toBe(false);
  });

  it('la fila queda donde se soltó: después de un bloque, arriba de todo o, si el bloque ya no está, al final', () => {
    const blocks: DocsBlock[] = [
      { id: 'a', type: 'paragraph', content: 'Uno' },
      { id: 'b', type: 'toggle', content: 'Dos' },
      { id: 'c', type: 'paragraph', content: 'Hijo', indent: 1 },
      { id: 'd', type: 'paragraph', content: 'Tres' },
    ];
    expect(withSubpageBlock(blocks, ID, 'Guía', 'n', 'a').map((b) => b.id)).toEqual(['a', 'n', 'b', 'c', 'd']);
    expect(withSubpageBlock(blocks, ID, 'Guía', 'n', '').map((b) => b.id)).toEqual(['n', 'a', 'b', 'c', 'd']);
    expect(withSubpageBlock(blocks, ID, 'Guía', 'n', 'zz').map((b) => b.id)).toEqual(['a', 'b', 'c', 'd', 'n']);
    // Después de un bloque con hijos: entra como el primero de ellos (no se queda con los hijos del toggle).
    const inToggle = withSubpageBlock(blocks, ID, 'Guía', 'n', 'b');
    expect(inToggle.map((b) => b.id)).toEqual(['a', 'b', 'n', 'c', 'd']);
    expect(inToggle[2]).toMatchObject({ type: 'subpage', content: pageLinkHtml(ID, 'Guía'), indent: 1 });
    // Ya tiene su fila: nada que guardar.
    expect(withSubpageBlock(inToggle, ID, 'Guía', 'otra', 'a')).toBe(inToggle);
  });

  it('el guardado acepta dónde va la fila, solo como id de bloque', () => {
    expect(docPageUpdateSchema.parse({ parent_id: ID, subpage_after: 'abc-1' }).subpage_after).toBe('abc-1');
    expect(docPageUpdateSchema.parse({ parent_id: ID, subpage_after: '' }).subpage_after).toBe('');
    expect(() => docPageUpdateSchema.parse({ parent_id: ID, subpage_after: '<b>' })).toThrow();
  });
});
