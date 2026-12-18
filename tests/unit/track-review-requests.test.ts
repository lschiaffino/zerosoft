import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createIssue, createProject } from '@/lib/track-data';
import { MAX_REVIEW_REQUESTS, parseReviewRequests, reviewTargetOf } from '@/lib/track-pr-review-core';
import { listReviewRequests, looseLink, PrReviewError } from '@/lib/track-pr-review';
import { makeUser } from './helpers';

/** My issues › Reviews: la cola de PRs que piden review en GitHub, incluidos los que no tienen issue. */

const item = (repo: string, number: number, extra: Record<string, unknown> = {}) => ({
  number,
  title: `PR ${number}`,
  html_url: `https://github.com/${repo}/pull/${number}`,
  repository_url: `https://api.github.com/repos/${repo}`,
  state: 'open',
  draft: false,
  user: { login: 'octocat' },
  updated_at: '2026-12-17T10:00:00Z',
  pull_request: { url: 'x' },
  ...extra,
});

describe('parseReviewRequests', () => {
  it('lee los PRs de la búsqueda y deja afuera issues, cerrados, repos raros y repetidos', () => {
    const rows = parseReviewRequests({
      items: [
        item('acme/web', 42, { draft: true }),
        item('acme/web', 42),
        item('acme/api', 3, { pull_request: undefined }),
        item('acme/api', 4, { state: 'closed' }),
        item('../etc', 5, { repository_url: 'https://api.github.com/repos/../etc' }),
        item('acme/api', 6, { repository_url: 'https://evil.example/repos/acme/api' }),
        item('acme/api', 0),
        item('acme/api', 7, { updated_at: 'nope', user: null, title: 9 }),
      ],
    });
    expect(rows.map((r) => `${r.repo}#${r.number}`)).toEqual(['acme/web#42', 'acme/api#7']);
    expect(rows[0]).toMatchObject({ title: 'PR 42', draft: true, author: 'octocat', url: 'https://github.com/acme/web/pull/42', updatedAt: '2026-12-17T10:00:00.000Z' });
    expect(rows[1]).toMatchObject({ title: '', author: '', updatedAt: null, draft: false });
    expect(parseReviewRequests(null)).toEqual([]);
    expect(parseReviewRequests({ items: 'x' })).toEqual([]);
  });

  it('corta en el máximo', () => {
    const many = Array.from({ length: MAX_REVIEW_REQUESTS + 10 }, (_, i) => item('acme/web', i + 1));
    expect(parseReviewRequests({ items: many })).toHaveLength(MAX_REVIEW_REQUESTS);
  });
});

describe('reviewTargetOf y looseLink', () => {
  it('acepta owner/repo#n con forma de GitHub y nada más', () => {
    expect(reviewTargetOf('acme', 'web.app', '42')).toEqual({ repo: 'acme/web.app', number: 42 });
    expect(reviewTargetOf('acme', '..', '1')).toBeNull();
    expect(reviewTargetOf('ac.me', 'web', '1')).toBeNull();
    expect(reviewTargetOf('acme', 'web', '0')).toBeNull();
    expect(reviewTargetOf('acme', 'web', '1e3')).toBeNull();
    expect(reviewTargetOf('acme', 'web', '1234567890')).toBeNull();
  });

  it('un PR suelto es un vínculo sin issue', () => {
    expect(looseLink('acme/web', 42)).toMatchObject({ id: 'acme/web#42', issue_id: '', kind: 'pr', repo: 'acme/web', ref: '42' });
    expect(() => looseLink('../x', 1)).toThrow(PrReviewError);
  });
});

describe('listReviewRequests (GitHub falso)', () => {
  afterEach(() => vi.unstubAllEnvs());

  async function connect(ws: string, person: string, token: string, account = 'octo-fake') {
    await getDb()
      .prepare(
        "INSERT INTO fleet_connections (id, workspace_id, person_id, kind, label, account, token, token_hint, config, status, error, created_at, updated_at) VALUES (?, ?, ?, 'github', 'gh', ?, ?, '', '{}', 'ok', '', datetime('now'), datetime('now'))",
      )
      .run(crypto.randomUUID(), ws, person, account, token);
  }

  it('sin GitHub en Fleet: no conectado; con GitHub: los PRs sin repetir los que ya salen como issue', async () => {
    vi.stubEnv('FLEET_FAKE', '1');
    const u = await makeUser('review-queue');
    expect(await listReviewRequests(null, u.id, u.id)).toEqual({ connected: false, rows: [], error: null });

    const token = `fake-${crypto.randomUUID().slice(0, 8)}`;
    await connect(u.id, u.id, token);
    const first = await listReviewRequests(null, u.id, u.id);
    expect(first.connected).toBe(true);
    expect(first.error).toBeNull();
    expect(first.rows.map((r) => `${r.repo}#${r.number}`)).toEqual(['acme/e2e#7', 'acme/web#42']);
    expect(first.rows.every((r) => r.issue === null)).toBe(true);

    // acme/e2e#7 vinculado a un issue con el pedido registrado: ya sale arriba, no se repite.
    // acme/web#42 vinculado sin el pedido: sigue en la cola, con el issue al lado.
    const team = await createProject(u.id, null, { name: 'Queue' });
    const a = await createIssue(team.id, u.id, { title: 'Con pedido', description: [] }, { source: 'app' });
    const b = await createIssue(team.id, u.id, { title: 'Sin pedido', description: [] }, { source: 'app' });
    const link = (issueId: string, repo: string, ref: string, reviews: Record<string, string>) =>
      getDb()
        .prepare("INSERT INTO track_issue_links (id, issue_id, kind, repo, ref, url, state, reviews) VALUES (?, ?, 'pr', ?, ?, '', 'open', ?)")
        .run(crypto.randomUUID(), issueId, repo, ref, JSON.stringify(reviews));
    await link(a.id, 'acme/e2e', '7', { 'Octo-Fake': 'requested' });
    await link(b.id, 'acme/web', '42', { someone: 'approved' });
    const second = await listReviewRequests(null, u.id, u.id);
    expect(second.rows.map((r) => `${r.repo}#${r.number}`)).toEqual(['acme/web#42']);
    expect(second.rows[0].issue).toEqual({ id: b.id, identifier: b.identifier });

    // Un issue de otro workspace con el mismo PR no cuenta.
    const v = await makeUser('review-queue-other');
    const theirs = await createProject(v.id, null, { name: 'Theirs' });
    const c = await createIssue(theirs.id, v.id, { title: 'Ajeno', description: [] }, { source: 'app' });
    await link(c.id, 'acme/web', '42', { 'octo-fake': 'requested' });
    expect((await listReviewRequests(null, u.id, u.id)).rows[0].issue?.id).toBe(b.id);
    // Otra persona del mismo workspace no ve la cola de esta.
    expect((await listReviewRequests(null, u.id, v.id)).connected).toBe(false);
  });

  it('una cuenta que GitHub no acepta da error; si otra anda, se ven los de esa', async () => {
    vi.stubEnv('FLEET_FAKE', '1');
    const u = await makeUser('review-queue-bad');
    await connect(u.id, u.id, 'fake-bad', 'bad-account');
    expect(await listReviewRequests(null, u.id, u.id)).toEqual({ connected: true, rows: [], error: 'github_unauthorized' });
    await connect(u.id, u.id, `fake-${crypto.randomUUID().slice(0, 8)}`);
    const both = await listReviewRequests(null, u.id, u.id);
    expect(both.error).toBeNull();
    expect(both.rows).toHaveLength(2);
    const w = await makeUser('review-queue-none');
    await connect(w.id, w.id, `fake-noreviews-${crypto.randomUUID().slice(0, 8)}`);
    expect(await listReviewRequests(null, w.id, w.id)).toEqual({ connected: true, rows: [], error: null });
  });
});
