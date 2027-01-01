// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Los borradores de Lines viven en localStorage, como WhatsApp Web: cerrar la pestaña (o el navegador) no pierde lo
 * escrito sin mandar. Antes vivían en sessionStorage y se perdían. Lo que una pestaña vieja tenía ahí pasa a
 * localStorage una vez; la fila de la lista (que todavía lee sessionStorage) recibe una copia al pedir la clave; cerrar
 * sesión los borra. Textos inventados.
 */

async function fresh() {
  vi.resetModules();
  const send = await import('@/lib/optimistic-send');
  const opt = await import('@/components/groups/optimistic');
  const drafts = await import('@/components/groups/lines-drafts');
  return { ...send, ...opt, ...drafts };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('moveLinesDrafts', () => {
  it('pasa los borradores de la pestaña a localStorage sin pisar lo más nuevo, y una sola vez', async () => {
    const { moveLinesDrafts } = await fresh();
    sessionStorage.setItem('gr-draft:me:chat-a', 'Te confirmo mañana');
    sessionStorage.setItem('gr-draft:me:chat-b', 'viejo');
    sessionStorage.setItem('zs-groups-inbox', '{}');
    localStorage.setItem('gr-draft:me:chat-b', 'nuevo de otra pestaña');
    moveLinesDrafts(sessionStorage, localStorage);
    expect(localStorage.getItem('gr-draft:me:chat-a')).toBe('Te confirmo mañana');
    expect(localStorage.getItem('gr-draft:me:chat-b')).toBe('nuevo de otra pestaña');
    expect(sessionStorage.getItem('gr-draft:me:chat-a')).toBeNull();
    // Lo que no es un borrador queda donde estaba.
    expect(sessionStorage.getItem('zs-groups-inbox')).toBe('{}');
    expect(localStorage.getItem('zs-groups-inbox')).toBeNull();

    // Ya pasó: la copia que quedó en la pestaña de un borrador que otra pestaña mandó no revive al recargar.
    localStorage.removeItem('gr-draft:me:chat-a');
    sessionStorage.setItem('gr-draft:me:chat-a', 'Te confirmo mañana');
    moveLinesDrafts(sessionStorage, localStorage);
    expect(localStorage.getItem('gr-draft:me:chat-a')).toBeNull();
  });
});

describe('borradores de Lines en localStorage', () => {
  it('lo escrito sobrevive a cerrar la pestaña: otra pestaña lo lista y la fila lo lee', async () => {
    const { linesDraftKey, linesDraftStorage, listLinesDrafts } = await fresh();
    linesDraftStorage()?.setItem(linesDraftKey('me', 'chat-a'), 'Gracias, lo reviso');
    expect(localStorage.getItem('gr-draft:me:chat-a')).toBe('Gracias, lo reviso');

    // Se cierra la pestaña: su sessionStorage se va. Otra pestaña (módulos nuevos) encuentra el borrador.
    sessionStorage.clear();
    const next = await fresh();
    expect(next.listLinesDrafts('me', next.linesDraftStorage())).toEqual([{ chatId: 'chat-a', text: 'Gracias, lo reviso' }]);
    // La fila de la lista lee sessionStorage justo después de pedir la clave: la copia está.
    const key = next.linesDraftKey('me', 'chat-a');
    expect(sessionStorage.getItem(key)).toBe('Gracias, lo reviso');
    // Mandado desde otra pestaña: al pedir la clave de nuevo, la copia se va.
    localStorage.removeItem(key);
    next.linesDraftKey('me', 'chat-a');
    expect(sessionStorage.getItem(key)).toBeNull();
    // Los de otra persona en el mismo navegador no se listan.
    localStorage.setItem('gr-draft:other:chat-b', 'De otra persona');
    expect(listLinesDrafts('me', localStorage)).toEqual([]);
  });

  it('un borrador que estaba en la pestaña antes del cambio no se pierde', async () => {
    sessionStorage.setItem('gr-draft:me:chat-a', 'lo que estaba escribiendo');
    const { linesDraftKey, linesDraftStorage } = await fresh();
    expect(linesDraftStorage()?.getItem(linesDraftKey('me', 'chat-a'))).toBe('lo que estaba escribiendo');
    expect(localStorage.getItem('gr-draft:me:chat-a')).toBe('lo que estaba escribiendo');
  });

  it('cerrar sesión borra los borradores de localStorage y de la pestaña, y deja lo demás', async () => {
    const { linesDraftKey, linesDraftStorage } = await fresh();
    linesDraftStorage()?.setItem(linesDraftKey('me', 'chat-a'), 'borrador de A');
    localStorage.setItem('gr-draft:other:chat-b', 'borrador de B');
    linesDraftKey('me', 'chat-a');
    localStorage.setItem('otra-cosa', 'queda');
    const { clearOfflineData } = await import('@/lib/offline-queue');
    await clearOfflineData().catch(() => undefined);
    expect(Object.keys(localStorage).filter((k) => k.startsWith('gr-draft:'))).toEqual([]);
    expect(Object.keys(sessionStorage).filter((k) => k.startsWith('gr-draft:'))).toEqual([]);
    expect(localStorage.getItem('otra-cosa')).toBe('queda');
  });
});
