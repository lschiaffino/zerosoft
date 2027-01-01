/**
 * Archivar rápido (E en Inbox, archivar en Lines): una relectura de la lista que salió antes de que el servidor
 * confirmara no vuelve a poner el chat (lib/leaving-rows.ts).
 */
import { describe, expect, it } from 'vitest';
import { LeavingRows } from '@/lib/leaving-rows';

describe('chats recién sacados de la lista', () => {
  it('una relectura pedida antes de la confirmación no los vuelve a poner; una pedida después, sí manda', () => {
    const l = new LeavingRows();
    l.mark(['a'], 'inbox', 1000);
    // Relectura en curso desde antes de archivar, y otra mientras el servidor todavía no contestó.
    expect([...l.hiddenFor('inbox', 900)]).toEqual(['a']);
    expect([...l.hiddenFor('inbox', 1500)]).toEqual(['a']);
    l.settle(['a'], true, 2000);
    // Salió antes de la confirmación: todavía puede traerlo.
    expect([...l.hiddenFor('inbox', 1900)]).toEqual(['a']);
    // Pedida después: ya refleja el archivado, se deja de filtrar (y si lo trae, es que volvió de verdad).
    expect([...l.hiddenFor('inbox', 2100)]).toEqual([]);
    expect([...l.hiddenFor('inbox', 900)]).toEqual([]);
  });

  it('solo en la lista de la que salió: en Archivados se ve', () => {
    const l = new LeavingRows();
    l.mark(['a'], 'inbox', 1000);
    expect([...l.hiddenFor('archived', 1500)]).toEqual([]);
    expect([...l.hiddenFor('inbox', 1500)]).toEqual(['a']);
  });

  it('si falla o se deshace, vuelve enseguida', () => {
    const l = new LeavingRows();
    l.mark(['a', 'b'], 'inbox', 1000);
    l.settle(['a'], false, 1200);
    l.forget(['b']);
    expect([...l.hiddenFor('inbox', 1100)]).toEqual([]);
  });

  it('sin confirmación nunca, deja de filtrar a los 30 s', () => {
    const l = new LeavingRows();
    l.mark(['a'], 'inbox', 1000);
    expect([...l.hiddenFor('inbox', 1000 + LeavingRows.MAX_MS + 1)]).toEqual([]);
  });
});
