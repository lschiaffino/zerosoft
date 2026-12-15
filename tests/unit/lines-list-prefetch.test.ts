/**
 * Lines: el script del layout pide la primera página de la lista con la misma URL que va a pedir InboxShell
 * (lib/groups-list-prefetch.ts), así la bandeja usa esa respuesta y no espera al JS. Con una lista guardada o una
 * búsqueda en la URL no pide nada. La respuesta se usa una sola vez y solo para la misma URL.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstListQuery, listPrefetchScript, listUrl, takeListPrefetch } from '@/lib/groups-list-prefetch';
import { fetchIfChanged } from '@/lib/conditional-fetch';

/** Corre el script como en el navegador, con `search` en la URL; devuelve lo que pidió. */
function run(line: string, search: string): { url: string } | undefined {
  const win: Record<string, unknown> = { fetch: () => Promise.resolve(new Response('{}')) };
  const fetchFn = vi.fn(() => Promise.resolve(new Response('{}')));
  win.fetch = fetchFn;
  new Function('window', 'location', 'fetch', 'URLSearchParams', listPrefetchScript(line))(win, { search }, fetchFn, URLSearchParams);
  const got = win.__zsLinesList as { url: string } | undefined;
  if (got) expect(fetchFn).toHaveBeenCalledWith(got.url, { credentials: 'same-origin' });
  return got;
}

afterEach(() => {
  delete (globalThis as Record<string, unknown>).window;
});

describe('Lines: la lista pedida antes de hidratar', () => {
  it('la misma URL que el primer pedido de la bandeja: todas, una línea, un grupo, con carpeta', () => {
    for (const [line, folder] of [
      ['all', ''],
      ['num-1', ''],
      ['g:grp-1', ''],
      ['all', 'fld-1'],
      ['num-1', 'none'],
    ]) {
      const got = run(line, folder ? `?folder=${folder}` : '');
      expect(got?.url).toBe(listUrl(firstListQuery(line, folder)));
    }
    // Lo mismo que arma InboxShell: number / linegroup antes que folder.
    expect(listUrl(firstListQuery('g:grp-1', 'fld-1'))).toBe('/api/groups/chats?linegroup=grp-1&folder=fld-1&cursor=&limit=60');
    expect(listUrl(firstListQuery('all', ''))).toBe('/api/groups/chats?&cursor=&limit=60');
  });

  it('con una lista guardada o una búsqueda en la URL no pide nada', () => {
    expect(run('all', '?list=l1')).toBeUndefined();
    expect(run('all', '?q=ana')).toBeUndefined();
  });

  it('el id de la línea no puede cortar el script', () => {
    const got = run('</script><b>"x', '');
    expect(got?.url).toContain('number=');
    expect(listPrefetchScript('</script>')).not.toContain('</script>');
  });

  it('se usa una vez y solo para la misma URL; la bandeja lee esa respuesta', async () => {
    const res = Promise.resolve(new Response(JSON.stringify({ chats: [1] }), { status: 200, headers: { etag: 'W/"a"' } }));
    (globalThis as Record<string, unknown>).window = { __zsLinesList: { url: '/api/groups/chats?&cursor=&limit=60', res } };
    expect(takeListPrefetch('/api/groups/chats?number=x&cursor=&limit=60')).toBeNull();
    // No coincidía: su cuerpo se cancela (sin leer, el pedido quedaría abierto).
    expect((await res).bodyUsed || (await res).body?.locked).toBe(true);
    // Ya se consumió (aunque no coincidiera): no queda para después.
    expect(takeListPrefetch('/api/groups/chats?&cursor=&limit=60')).toBeNull();
    const res2 = Promise.resolve(new Response(JSON.stringify({ chats: [1] }), { status: 200, headers: { etag: 'W/"a"' } }));
    (globalThis as Record<string, unknown>).window = { __zsLinesList: { url: '/api/groups/chats?&cursor=&limit=60', res: res2 } };
    const pending = takeListPrefetch('/api/groups/chats?&cursor=&limit=60');
    expect(pending).not.toBeNull();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const r = await fetchIfChanged<{ chats: number[] }>('/api/groups/chats?&cursor=&limit=60', null, undefined, pending);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(r).toEqual({ state: 'fresh', data: { chats: [1] }, etag: 'W/"a"' });
    fetchSpy.mockRestore();
  });
});
