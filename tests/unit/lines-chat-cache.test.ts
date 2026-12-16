/**
 * La copia de los chats de Lines en la pestaña (components/groups/chat-cache.ts): abrir un chat ya visto es
 * instantáneo y se pone al día; un pedido adelantado (mouse sobre la fila) sirve para abrirlo un rato; un chat que ya
 * no existe se olvida; lo que todavía no salió no queda en la copia. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cachedChat, forgetChat, loadChat, prefetchChat, PREFETCH_FRESH_MS, rememberChat, resetChatCache, type ChatPage } from '@/components/groups/chat-cache';

const page = (id: string, ids: string[]): ChatPage => ({ chat: { id, unread: 0 }, messages: ids.map((m) => ({ id: m })), pinned: [] }) as unknown as ChatPage;
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

beforeEach(() => resetChatCache());

describe('copia de chats de Lines', () => {
  it('pide la página del chat y la deja como copia', async () => {
    const fetcher = vi.fn(async () => ok(page('c1', ['m1'])));
    const res = await loadChat('c1', 0, fetcher as unknown as typeof fetch);
    expect(res.state).toBe('ok');
    expect(fetcher).toHaveBeenCalledWith('/api/groups/chats/c1?part=page', expect.anything());
    expect(cachedChat('c1')?.messages.map((m) => m.id)).toEqual(['m1']);
  });

  it('el pedido adelantado sirve para abrir mientras es reciente; después se pide de nuevo', async () => {
    const fetcher = vi.fn(async () => ok(page('c2', ['m1'])));
    const f = fetcher as unknown as typeof fetch;
    prefetchChat('c2', 1000, f);
    prefetchChat('c2', 1050, f);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await loadChat('c2', 1000 + PREFETCH_FRESH_MS - 1, f);
    expect(fetcher).toHaveBeenCalledTimes(1);
    // Usado una vez: abrirlo de nuevo pide lo último.
    await loadChat('c2', 1000 + PREFETCH_FRESH_MS - 1, f);
    expect(fetcher).toHaveBeenCalledTimes(2);
    prefetchChat('c2', 5000, f);
    await loadChat('c2', 5000 + PREFETCH_FRESH_MS + 1, f);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it('un chat borrado o sin acceso se olvida; un error de red deja la copia', async () => {
    rememberChat(page('c3', ['m1']));
    expect((await loadChat('c3', 0, (async () => new Response('', { status: 500 })) as unknown as typeof fetch)).state).toBe('error');
    expect(cachedChat('c3')).toBeDefined();
    expect((await loadChat('c3', 0, (async () => { throw new Error('offline'); }) as unknown as typeof fetch)).state).toBe('error');
    expect(cachedChat('c3')).toBeDefined();
    for (const status of [404, 403]) {
      rememberChat(page('c3', ['m1']));
      expect((await loadChat('c3', 0, (async () => new Response('', { status })) as unknown as typeof fetch)).state).toBe('gone');
      expect(cachedChat('c3')).toBeUndefined();
    }
  });

  it('lo que todavía no salió no queda en la copia, y guarda los últimos mensajes', () => {
    rememberChat(page('c4', ['a', 'tmp-1', 'b']), (id) => id.startsWith('tmp-'));
    expect(cachedChat('c4')?.messages.map((m) => m.id)).toEqual(['a', 'b']);
    rememberChat(page('c5', Array.from({ length: 300 }, (_, i) => `m${i}`)));
    const kept = cachedChat('c5')!.messages;
    expect(kept).toHaveLength(200);
    expect(kept.at(-1)?.id).toBe('m299');
    forgetChat('c5');
    expect(cachedChat('c5')).toBeUndefined();
  });

  it('recuerda hasta 20 chats (los últimos abiertos)', () => {
    for (let i = 0; i < 25; i++) rememberChat(page(`k${i}`, []));
    expect(cachedChat('k0')).toBeUndefined();
    expect(cachedChat('k24')).toBeDefined();
  });

  it('un id con caracteres raros va codificado en la URL', async () => {
    const fetcher = vi.fn(async () => new Response('', { status: 404 }));
    await loadChat('a/b?c', 0, fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledWith('/api/groups/chats/a%2Fb%3Fc?part=page', expect.anything());
  });
});

describe('el código del chat va aparte del de la lista', () => {
  it('la bandeja (InboxShell) y ClientChat no importan ChatThread de forma directa (solo tipos o import())', async () => {
    const fs = await import('fs');
    for (const file of ['components/groups/InboxShell.tsx', 'components/groups/ClientChat.tsx', 'components/groups/chat-cache.ts', 'components/groups/thread-loaded.ts']) {
      const src = fs.readFileSync(file, 'utf8');
      const direct = [...src.matchAll(/^import\s+(?!type\b)([^;]*?)\s+from\s+'([^']+)';/gms)].filter((m) => /(^|\/)ChatThread$/.test(m[2]));
      expect(direct.map((m) => m[0]), file).toEqual([]);
    }
    expect(fs.readFileSync('components/groups/ClientChat.tsx', 'utf8')).toMatch(/import\('\.\/ChatThread'\)/);
  });
});
