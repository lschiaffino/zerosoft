import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Conditional } from '@/lib/conditional-fetch';
import { PREFETCH_FRESH_MS, prefetchThread, resetThreadPrefetch, takePrefetched, threadUrl } from '@/components/inbox/thread-prefetch';

const fresh = (data: unknown): Promise<Conditional<unknown>> => Promise.resolve({ state: 'fresh', data, etag: 'e1' });

beforeEach(() => resetThreadPrefetch());

describe('Inbox: el pedido adelantado al apretar una fila', () => {
  it('apretar pide la conversación y abrirla usa ese mismo pedido', async () => {
    const fetcher = vi.fn((url: string) => fresh({ url }));
    prefetchThread('t1', 1000, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(threadUrl('t1'));
    const got = await takePrefetched<{ url: string }>('t1', 1100);
    expect(got).toEqual({ state: 'fresh', data: { url: '/api/inbox/threads/t1' }, etag: 'e1' });
  });

  it('se entrega una sola vez', () => {
    prefetchThread('t1', 1000, () => fresh(1));
    expect(takePrefetched('t1', 1100)).not.toBeNull();
    expect(takePrefetched('t1', 1200)).toBeNull();
  });

  it('apretar dos veces seguidas la misma fila no pide dos veces', () => {
    const fetcher = vi.fn(() => fresh(1));
    prefetchThread('t1', 1000, fetcher);
    prefetchThread('t1', 1500, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    prefetchThread('t1', 1000 + PREFETCH_FRESH_MS, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('un pedido viejo no sirve para abrir: se pide de nuevo', () => {
    prefetchThread('t1', 1000, () => fresh(1));
    expect(takePrefetched('t1', 1000 + PREFETCH_FRESH_MS)).toBeNull();
    // Y ya no queda guardado.
    expect(takePrefetched('t1', 1001)).toBeNull();
  });

  it('otra conversación no recibe el pedido de esta', () => {
    prefetchThread('t1', 1000, () => fresh(1));
    expect(takePrefetched('t2', 1100)).toBeNull();
  });

  it('filas apretadas que nunca se abrieron no se juntan sin tope', () => {
    for (let i = 0; i < 20; i++) prefetchThread(`t${i}`, 1000 + i, () => fresh(i));
    expect(takePrefetched('t0', 1100)).toBeNull();
    expect(takePrefetched('t19', 1100)).not.toBeNull();
  });
});
