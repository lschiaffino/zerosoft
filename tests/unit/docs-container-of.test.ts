import { describe, expect, it } from 'vitest';
import { columnOf, containerOf, scopeBaseIndent, visualIndent } from '@/lib/docs-columns';
import type { DocsBlock } from '@/lib/docs-types';

const b = (id: string, type: DocsBlock['type'], indent = 0): DocsBlock => ({ id, type, content: '', ...(indent ? { indent } : {}) });

describe('Docs: contenedor de un bloque', () => {
  const blocks: DocsBlock[] = [
    b('p0', 'paragraph'),
    b('cols', 'columns'),
    b('c1', 'column', 1),
    b('a', 'paragraph', 2),
    b('t', 'toggle', 2),
    b('ta', 'paragraph', 3),
    b('c2', 'column', 1),
    b('bb', 'paragraph', 2),
    b('s', 'synced'),
    b('sa', 'paragraph', 1),
    b('sb', 'bulleted_list_item', 2),
    b('p1', 'paragraph'),
    b('tg', 'toggle'),
    b('tga', 'paragraph', 1),
  ];
  const at = (id: string) => blocks.findIndex((x) => x.id === id);

  it('un bloque sin sangría no tiene contenedor, aunque haya columnas antes', () => {
    for (const id of ['p0', 'cols', 's', 'p1', 'tg']) {
      expect(containerOf(blocks, at(id))).toBe(-1);
      expect(columnOf(blocks, at(id))).toBe(-1);
      expect(scopeBaseIndent(blocks, at(id))).toBe(0);
    }
  });

  it('adentro de una columna o de un sincronizado encuentra el más cercano', () => {
    expect(containerOf(blocks, at('a'))).toBe(at('c1'));
    expect(containerOf(blocks, at('ta'))).toBe(at('c1'));
    expect(containerOf(blocks, at('bb'))).toBe(at('c2'));
    expect(columnOf(blocks, at('ta'))).toBe(at('c1'));
    expect(containerOf(blocks, at('sa'))).toBe(at('s'));
    expect(containerOf(blocks, at('sb'))).toBe(at('s'));
    expect(columnOf(blocks, at('sb'))).toBe(-1);
    // La columna misma cuelga del bloque de columnas, que no es contenedor.
    expect(containerOf(blocks, at('c1'))).toBe(-1);
  });

  it('anidado en un toggle fuera de columnas no tiene contenedor y conserva su sangría', () => {
    expect(containerOf(blocks, at('tga'))).toBe(-1);
    expect(visualIndent(blocks, at('tga'))).toBe(1);
    expect(visualIndent(blocks, at('ta'))).toBe(1);
    expect(visualIndent(blocks, at('a'))).toBe(0);
  });

  it('en una página larga sin anidar no recorre los bloques anteriores', () => {
    const flat = Array.from({ length: 5000 }, (_, i) => b(`f${i}`, 'paragraph'));
    let reads = 0;
    const counted = new Proxy(flat, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
        return Reflect.get(target, key, receiver);
      },
    });
    for (let i = 0; i < counted.length; i++) containerOf(counted, i);
    // Una lectura por bloque (la suya); antes eran 12 millones.
    expect(reads).toBeLessThan(flat.length * 3);
  });
});
