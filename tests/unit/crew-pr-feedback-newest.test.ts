import { afterEach, describe, expect, it, vi } from 'vitest';
import { lastPage, readPrFeedback } from '@/lib/crew/pr-feedback';

// GitHub devuelve las reviews y la conversación de un PR de la más vieja a la más nueva, sin opción para invertir.
// Con más de 100, la primera página son las 100 más viejas: lo último que dijo el reviewer no llegaba al agente.
// Ahora, si hay más páginas, se leen las dos últimas.

const API = 'https://api.github.com';
const reply = (body: unknown, link = '') =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...(link ? { link } : {}) } });

/** Comentarios 1..total de la conversación, de a 100 por página, con el Link de GitHub. */
function conversationPage(total: number, page: number, path: string) {
  const per = 100;
  const pages = Math.ceil(total / per);
  const items = Array.from({ length: Math.max(0, Math.min(per, total - (page - 1) * per)) }, (_, i) => {
    const n = (page - 1) * per + i + 1;
    return { id: n, user: { login: 'rev' }, body: `comment ${n}`, html_url: '', created_at: new Date(Date.UTC(2026, 11, 1, 0, n)).toISOString() };
  });
  const url = (p: number) => `<${API}/repositories/1${path}?per_page=100&page=${p}>`;
  const link = pages > 1 ? [page < pages ? `${url(page + 1)}; rel="next"` : '', `${url(pages)}; rel="last"`].filter(Boolean).join(', ') : '';
  return reply(items, link);
}

describe('Crew comentarios del PR: los más nuevos', () => {
  it('lastPage lee la última página del Link de GitHub', () => {
    expect(lastPage(null)).toBe(1);
    expect(lastPage('')).toBe(1);
    expect(lastPage(`<${API}/repositories/1/issues/7/comments?per_page=100&page=2>; rel="next", <${API}/repositories/1/issues/7/comments?per_page=100&page=3>; rel="last"`)).toBe(3);
    expect(lastPage(`<${API}/x?page=1>; rel="prev", <${API}/x?page=1>; rel="first"`)).toBe(1);
    // Un número absurdo no hace pedir miles de páginas.
    expect(lastPage(`<${API}/x?page=999999999>; rel="last"`)).toBe(1);
  });

  it('con 250 comentarios en la conversación, llegan los más nuevos, y solo se piden las páginas del final', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const u = new URL(String(input));
        calls.push(u.pathname + u.search);
        if (u.pathname.endsWith('/graphql')) return reply({ data: null });
        if (u.pathname === '/repos/acme/web/pulls/7') return reply({ head: { sha: 'x' } });
        if (u.pathname === '/repos/acme/web/issues/7/comments') return conversationPage(250, Number(u.searchParams.get('page') ?? 1), '/issues/7/comments');
        return reply([]);
      }),
    );
    const fb = await readPrFeedback('ghp_test', 'acme/web', 7);
    expect(fb.comments[0]).toMatchObject({ id: 'comment:250', body: 'comment 250' });
    expect(fb.comments.some((c) => c.id === 'comment:1')).toBe(false);
    const pages = calls.filter((c) => c.startsWith('/repos/acme/web/issues/7/comments')).map((c) => new URLSearchParams(c.split('?')[1]).get('page') ?? '1');
    expect(pages.sort()).toEqual(['1', '2', '3']);
  });

  it('si las páginas del final fallan, quedan los de la primera (como antes) en vez de ninguno', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const u = new URL(String(input));
        if (u.pathname.endsWith('/graphql')) return reply({ data: null });
        if (u.pathname === '/repos/acme/web/pulls/7') return reply({ head: { sha: 'x' } });
        if (u.pathname === '/repos/acme/web/issues/7/comments') {
          const page = Number(u.searchParams.get('page') ?? 1);
          return page === 1 ? conversationPage(250, 1, '/issues/7/comments') : new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } });
        }
        return reply([]);
      }),
    );
    const fb = await readPrFeedback('ghp_test', 'acme/web', 7);
    expect(fb.comments[0]).toMatchObject({ id: 'comment:100' });
    expect(fb.unavailable).toEqual([]);
  });

  it('con una sola página no pide nada más', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const u = new URL(String(input));
        calls.push(u.pathname + u.search);
        if (u.pathname.endsWith('/graphql')) return reply({ data: null });
        if (u.pathname === '/repos/acme/web/pulls/7') return reply({ head: { sha: 'x' } });
        if (u.pathname === '/repos/acme/web/issues/7/comments') return conversationPage(3, 1, '/issues/7/comments');
        return reply([]);
      }),
    );
    const fb = await readPrFeedback('ghp_test', 'acme/web', 7);
    expect(fb.comments.map((c) => c.id)).toEqual(['comment:3', 'comment:2', 'comment:1']);
    expect(calls.filter((c) => c.startsWith('/repos/acme/web/issues/7/comments'))).toHaveLength(1);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
