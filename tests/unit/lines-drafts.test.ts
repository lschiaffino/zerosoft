/**
 * Lines, la vista Borradores (components/groups/lines-drafts.ts): junta del navegador los borradores de quien mira,
 * con texto; los de otra persona, los vacíos y las otras claves no cuentan. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { discardLinesDraft, draftPreview, listLinesDrafts } from '@/components/groups/lines-drafts';
import { LINES_DRAFT_PREFIX } from '@/lib/optimistic-send';

function memory(entries: Record<string, string>) {
  const map = new Map(Object.entries(entries));
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    removeItem: (k: string) => void map.delete(k),
    has: (k: string) => map.has(k),
  };
}

describe('borradores de Lines', () => {
  it('lista solo los de quien mira y con texto', () => {
    const store = memory({
      [`${LINES_DRAFT_PREFIX}me:chat-b`]: 'Te confirmo mañana',
      [`${LINES_DRAFT_PREFIX}me:chat-a`]: 'Dale',
      [`${LINES_DRAFT_PREFIX}me:chat-blank`]: '   \n ',
      [`${LINES_DRAFT_PREFIX}me:chat-slash`]: '/assi',
      [`${LINES_DRAFT_PREFIX}other:chat-c`]: 'De otra persona',
      [`${LINES_DRAFT_PREFIX}chat-legacy`]: 'Clave vieja sin persona',
      'zs-something-else': 'otra cosa',
    });
    expect(listLinesDrafts('me', store)).toEqual([
      { chatId: 'chat-a', text: 'Dale' },
      { chatId: 'chat-b', text: 'Te confirmo mañana' },
    ]);
    expect(listLinesDrafts('other', store)).toEqual([{ chatId: 'chat-c', text: 'De otra persona' }]);
  });

  it('sin persona o sin storage no hay borradores', () => {
    expect(listLinesDrafts('', memory({ [`${LINES_DRAFT_PREFIX}:x`]: 'hola' }))).toEqual([]);
    expect(listLinesDrafts('me', null)).toEqual([]);
    const broken = { length: 1, key: () => { throw new Error('denied'); }, getItem: () => null, removeItem: () => undefined };
    expect(listLinesDrafts('me', broken)).toEqual([]);
  });

  it('descartar borra solo ese borrador', () => {
    const store = memory({ [`${LINES_DRAFT_PREFIX}me:a`]: 'uno', [`${LINES_DRAFT_PREFIX}me:b`]: 'dos' });
    discardLinesDraft('me', 'a', store);
    expect(store.has(`${LINES_DRAFT_PREFIX}me:a`)).toBe(false);
    expect(listLinesDrafts('me', store)).toEqual([{ chatId: 'b', text: 'dos' }]);
  });

  it('la vista previa va en una línea y se corta', () => {
    expect(draftPreview('Hola\n\n  qué   tal ')).toBe('Hola qué tal');
    const long = 'a'.repeat(300);
    expect(draftPreview(long, 20)).toHaveLength(20);
    expect(draftPreview(long, 20).endsWith('…')).toBe(true);
  });
});
