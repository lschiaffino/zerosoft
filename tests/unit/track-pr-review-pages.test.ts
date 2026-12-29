import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConnection } from '@/lib/fleet/core';
import { applySuggestion, loadPrReview, setThreadResolved } from '@/lib/track-pr-review';
import { lastPageOf, nextThreadsCursor } from '@/lib/track-pr-review-core';
import type { TrackIssueLink } from '@/lib/track-github';
import { makeUser } from './helpers';

/**
 * Track › revisar un PR con mucho movimiento: GitHub da como mucho 100 por página, así que en un PR con más de 100
 * comentarios, reviews o hilos lo más nuevo quedaba afuera (y resolver o aplicar en esos hilos decía "no existe").
 * Contra el GitHub de mentira (FLEET_FAKE=1, "busy" en el token: 152 comentarios, 121 reviews, 152 hilos).
 */
beforeEach(() => vi.stubEnv('FLEET_FAKE', '1'));
afterEach(() => vi.unstubAllEnvs());

function linkOf(repo: string): TrackIssueLink {
  return {
    id: 'link-pages',
    issue_id: 'issue-pages',
    kind: 'pr',
    repo,
    ref: '42',
    url: `https://github.com/${repo}/pull/42`,
    title: 'Fix login redirect loop',
    state: 'open',
    branch: null,
    author: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

async function connected(token: string) {
  const u = await makeUser('track-pages');
  await createConnection({ ws: u.id, person: u.id, email: u.email, name: 'track-pages' }, { kind: 'github', token, repos: ['acme/web'] });
  return u.id;
}

describe('Track: revisar PRs con más de una página en GitHub', () => {
  it('trae todos los comentarios, reviews y estados de hilos, no solo los primeros 100', async () => {
    const id = await connected('fake-busy-load');
    const data = await loadPrReview(id, id, linkOf('acme/web'));
    expect(data.comments.map((c) => c.id)).toContain(10149);
    expect(data.comments).toHaveLength(151); // 150 + el de la línea 4 (el desactualizado no tiene línea)
    expect(data.reviews).toHaveLength(121);
    expect(data.reviews.at(-1)?.body).toBe('Looks close. One question on the redirect.');
    expect(Object.keys(data.threads)).toHaveLength(152); // también el hilo del comentario desactualizado
    expect(data.threads['10149']).toMatchObject({ threadId: 'PRRT_fake10149', resolved: false });
  });

  it('resuelve un hilo y aplica una sugerencia que están después de los primeros 100', async () => {
    const id = await connected('fake-busy-act');
    const link = linkOf('acme/web');
    expect(await setThreadResolved(id, id, link, 'PRRT_fake10140', true)).toMatchObject({ resolved: true });
    // Un hilo que no es de este PR sigue sin servir.
    await expect(setThreadResolved(id, id, link, 'PRRT_fake99999', true)).rejects.toMatchObject({ code: 'thread_not_found' });
    // La sugerencia del comentario 10145 no es una sugerencia: llega hasta "no se puede aplicar", no "no existe".
    await expect(applySuggestion(id, id, link, { commentId: 10145, sha: '' })).rejects.toMatchObject({ code: 'suggestion_invalid' });
  });

  it('un PR normal sigue con una sola página', async () => {
    const id = await connected('fake-pages-small');
    const data = await loadPrReview(id, id, linkOf('acme/web'));
    expect(data.comments.map((c) => c.id)).toEqual([2]);
    expect(data.reviews).toHaveLength(1);
  });
});

describe('lastPageOf y nextThreadsCursor', () => {
  it('lee la última página del Link de GitHub y descarta lo raro', () => {
    const link =
      '<https://api.github.com/repositories/1/pulls/42/comments?per_page=100&page=2>; rel="next", <https://api.github.com/repositories/1/pulls/42/comments?per_page=100&page=3>; rel="last"';
    expect(lastPageOf(link)).toBe(3);
    expect(lastPageOf('<https://api.github.com/x?page=2>; rel="prev", <https://api.github.com/x?page=1>; rel="first"')).toBe(1);
    expect(lastPageOf(null)).toBe(1);
    expect(lastPageOf('')).toBe(1);
    expect(lastPageOf('<https://api.github.com/x?page=0>; rel="last"')).toBe(1);
    expect(lastPageOf('<https://api.github.com/x?page=abc>; rel="last"')).toBe(1);
  });

  it('da el cursor de la página siguiente de hilos solo si hay más', () => {
    const body = (pageInfo: unknown) => ({ data: { repository: { pullRequest: { reviewThreads: { pageInfo, nodes: [] } } } } });
    expect(nextThreadsCursor(body({ hasNextPage: true, endCursor: 'Y3Vyc29yOjEwMA==' }))).toBe('Y3Vyc29yOjEwMA==');
    expect(nextThreadsCursor(body({ hasNextPage: false, endCursor: 'Y3Vyc29yOjEwMA==' }))).toBeNull();
    expect(nextThreadsCursor(body({ hasNextPage: true, endCursor: 42 }))).toBeNull();
    expect(nextThreadsCursor({})).toBeNull();
  });
});
