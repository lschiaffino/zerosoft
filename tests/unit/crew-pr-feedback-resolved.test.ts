import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseComments, readPrFeedback, resolvedThreadRoots } from '@/lib/crew/pr-feedback';

// Comentarios del PR: un hilo que ya se resolvió en GitHub no vuelve al agente (ni su primer comentario ni las
// respuestas). Si GitHub no deja leer los hilos, se muestran todos, como antes.
const threads = (nodes: Array<{ root: number; resolved: boolean }>) => ({
  data: {
    repository: {
      pullRequest: {
        reviewThreads: { nodes: nodes.map((n) => ({ id: `PRRT_${n.root}`, isResolved: n.resolved, viewerCanResolve: true, viewerCanUnresolve: false, comments: { nodes: [{ databaseId: n.root }] } })) },
      },
    },
  },
});

const inline = [
  { id: 10, user: { login: 'ana' }, path: 'src/a.ts', line: 3, body: 'Rename tmp', created_at: '2026-12-01T10:00:00Z' },
  { id: 11, in_reply_to_id: 10, user: { login: 'bo' }, path: 'src/a.ts', line: 3, body: 'Done', created_at: '2026-12-01T10:05:00Z' },
  { id: 20, user: { login: 'ana' }, path: 'src/b.ts', line: 8, body: 'Handle the null case', created_at: '2026-12-01T11:00:00Z' },
];

describe('Crew comentarios del PR: hilos resueltos', () => {
  it('saca el hilo resuelto entero y deja el abierto', () => {
    const resolved = resolvedThreadRoots(threads([{ root: 10, resolved: true }, { root: 20, resolved: false }]));
    expect([...resolved]).toEqual([10]);
    expect(parseComments(inline, [], [], resolved).map((c) => c.id)).toEqual(['inline:20']);
  });

  it('sin hilos leídos quedan todos', () => {
    expect(parseComments(inline, [], []).map((c) => c.id)).toEqual(['inline:20', 'inline:11', 'inline:10']);
    expect([...resolvedThreadRoots({ errors: [{ type: 'FORBIDDEN' }] })]).toEqual([]);
    expect([...resolvedThreadRoots(null)]).toEqual([]);
  });

  it('la lectura pide los hilos por GraphQL; si falla, no esconde nada', async () => {
    const calls: string[] = [];
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const fetchMock = (graphqlOk: boolean) =>
      vi.fn(async (url: string | URL | Request) => {
        const u = String(url);
        calls.push(u);
        if (u.endsWith('/graphql')) return graphqlOk ? reply(threads([{ root: 10, resolved: true }])) : reply({ message: 'nope' }, 403);
        if (u.endsWith('/pulls/7')) return reply({ head: { sha: 'x' } });
        if (u.includes('/pulls/7/comments')) return reply(inline);
        return reply([]);
      });

    vi.stubGlobal('fetch', fetchMock(true));
    const ok = await readPrFeedback('ghp_test', 'acme/web', 7);
    expect(ok.comments.map((c) => c.id)).toEqual(['inline:20']);
    expect(calls.some((u) => u.endsWith('/graphql'))).toBe(true);

    vi.stubGlobal('fetch', fetchMock(false));
    const fallback = await readPrFeedback('ghp_test', 'acme/web', 7);
    expect(fallback.comments.map((c) => c.id)).toEqual(['inline:20', 'inline:11', 'inline:10']);
    expect(fallback.unavailable).toEqual([]);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
