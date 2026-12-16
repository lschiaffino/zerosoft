import { describe, expect, it } from 'vitest';
import { parsePatch } from '@/lib/crew/types';
import {
  clipPatch,
  lineKey,
  linkStateOf,
  parsePrMeta,
  parseReviewComments,
  parseReviews,
  pickConnection,
  reviewPayload,
  reviewStateOf,
} from '@/lib/track-pr-review-core';
import { fakePrResponse } from '@/lib/track-pr-review-fake';

const auth = (token: string, extra: Record<string, string> = {}) => ({ headers: { authorization: `Bearer ${token}`, ...extra } });

describe('revisar un PR desde el issue: parsers de la API de GitHub', () => {
  it('la cabecera del PR: estado, ramas y números; merged gana sobre closed', () => {
    const meta = parsePrMeta('acme/web', {
      number: 42,
      title: 'Fix login',
      html_url: 'https://github.com/acme/web/pull/42',
      state: 'closed',
      merged: true,
      draft: false,
      user: { login: 'octocat' },
      head: { sha: 'abc1234', ref: 'octocat/eng-1-fix' },
      base: { ref: 'main' },
      additions: 9,
      deletions: 1,
      changed_files: 2,
    });
    expect(meta).toMatchObject({ repo: 'acme/web', number: 42, state: 'merged', author: 'octocat', headSha: 'abc1234', headRef: 'octocat/eng-1-fix', baseRef: 'main', additions: 9, changedFiles: 2 });
    expect(parsePrMeta('acme/web', { number: 1, state: 'closed', merged_at: null })?.state).toBe('closed');
    expect(parsePrMeta('acme/web', { message: 'Not Found' })).toBeNull();
    expect(parsePrMeta('acme/web', null)).toBeNull();
  });

  it('reviews: estados de GitHub a los de Track, sin borradores pendientes ni filas rotas', () => {
    expect(reviewStateOf('APPROVED')).toBe('approved');
    expect(reviewStateOf('changes_requested')).toBe('changes_requested');
    expect(reviewStateOf('PENDING')).toBeNull();
    const reviews = parseReviews([
      { id: 1, user: { login: 'a' }, state: 'APPROVED', body: '', submitted_at: '2026-12-01T10:00:00Z' },
      { id: 2, user: { login: 'b' }, state: 'PENDING', body: 'draft' },
      { id: 3, user: null, state: 'COMMENTED' },
      'nope',
    ]);
    expect(reviews).toEqual([{ id: 1, login: 'a', state: 'approved', body: '', at: '2026-12-01T10:00:00.000Z' }]);
    expect(parseReviews({ message: 'x' })).toEqual([]);
  });

  it('comentarios en líneas: los que quedaron fuera del diff (line null) no se cuelgan de ninguna línea', () => {
    const comments = parseReviewComments([
      { id: 1, user: { login: 'a' }, path: 'src/a.ts', line: 4, side: 'RIGHT', body: 'why?' },
      { id: 2, user: { login: 'a' }, path: 'src/a.ts', line: 2, side: 'LEFT', body: 'old' },
      { id: 3, user: { login: 'a' }, path: 'src/a.ts', line: null, body: 'outdated' },
    ]);
    expect(comments.map((c) => lineKey(c.path, c.side, c.line))).toEqual([lineKey('src/a.ts', 'RIGHT', 4), lineKey('src/a.ts', 'LEFT', 2)]);
  });

  it('un diff enorme se corta al final del último archivo entero', () => {
    const file = (n: number) => `diff --git a/f${n} b/f${n}\n--- a/f${n}\n+++ b/f${n}\n@@ -1 +1 @@\n-a\n+${'x'.repeat(50)}\n`;
    const patch = [1, 2, 3].map(file).join('');
    expect(clipPatch(patch, patch.length)).toEqual({ patch, truncated: false });
    const cut = clipPatch(patch, file(1).length + file(2).length + 10);
    expect(cut.truncated).toBe(true);
    expect(parsePatch(cut.patch).map((f) => f.path)).toEqual(['f1', 'f2']);
  });
});

describe('enviar una review', () => {
  it('pedir cambios o comentar sin comentarios en líneas pide texto; aprobar no', () => {
    expect(reviewPayload({ event: 'REQUEST_CHANGES', body: ' ', comments: [], commitId: '' })).toEqual({ ok: false, error: 'review_body_required' });
    expect(reviewPayload({ event: 'COMMENT', body: '', comments: [], commitId: '' })).toEqual({ ok: false, error: 'review_body_required' });
    expect(reviewPayload({ event: 'APPROVE', body: '', comments: [], commitId: 'abc1234' })).toEqual({ ok: true, payload: { event: 'APPROVE', commit_id: 'abc1234' } });
  });

  it('comentar solo con comentarios en líneas alcanza, y los vacíos no se mandan', () => {
    const r = reviewPayload({
      event: 'COMMENT',
      body: '',
      commitId: '',
      comments: [
        { path: 'src/a.ts', line: 4, side: 'RIGHT', body: ' why? ' },
        { path: 'src/a.ts', line: 5, side: 'RIGHT', body: '   ' },
      ],
    });
    expect(r).toEqual({ ok: true, payload: { event: 'COMMENT', comments: [{ path: 'src/a.ts', line: 4, side: 'RIGHT', body: 'why?' }] } });
  });

  it('más de 50 comentarios en líneas no se mandan', () => {
    const comments = Array.from({ length: 51 }, (_, i) => ({ path: 'a', line: i + 1, side: 'RIGHT' as const, body: 'x' }));
    expect(reviewPayload({ event: 'COMMENT', body: 'ok', comments, commitId: '' })).toEqual({ ok: false, error: 'too_many_comments' });
  });

  it('el estado que queda en el vínculo del issue', () => {
    expect(linkStateOf('APPROVE')).toBe('approved');
    expect(linkStateOf('REQUEST_CHANGES')).toBe('changes_requested');
    expect(linkStateOf('COMMENT')).toBe('commented');
  });

  it('la cuenta de Fleet: la que eligió el repo; si ninguna, la primera; sin cuentas, null', () => {
    const a = { id: 'a', repos: ['acme/api'] };
    const b = { id: 'b', repos: ['Acme/Web'] };
    expect(pickConnection([a, b], 'acme/web')?.id).toBe('b');
    expect(pickConnection([a, b], 'other/repo')?.id).toBe('a');
    expect(pickConnection([], 'acme/web')).toBeNull();
  });
});

describe('GitHub falso de la revisión (e2e y modo offline)', () => {
  it('el PR, su diff, sus reviews y comentarios tienen la forma de la API y pasan por los parsers', async () => {
    const base = 'https://api.github.com/repos/acme/e2e/pulls/7';
    const meta = parsePrMeta('acme/e2e', await (await fakePrResponse(base, auth('fake-1'))).json());
    expect(meta).toMatchObject({ number: 7, state: 'open', changedFiles: 2 });
    const diff = await (await fakePrResponse(base, auth('fake-1', { accept: 'application/vnd.github.diff' }))).text();
    const files = parsePatch(diff);
    expect(files.map((f) => [f.path, f.status])).toEqual([
      ['src/auth/redirect.ts', 'modified'],
      ['src/auth/redirect.test.ts', 'added'],
    ]);
    // El comentario del fake cae en una línea que existe del lado nuevo.
    const comments = parseReviewComments(await (await fakePrResponse(`${base}/comments`, auth('fake-1'))).json());
    expect(comments).toHaveLength(1);
    expect(files[0].lines.some((l) => l.newNo === comments[0].line && l.kind !== 'del')).toBe(true);
  });

  it('una review enviada aparece en la lista; un token de solo lectura recibe 403 y uno malo 401', async () => {
    const url = 'https://api.github.com/repos/acme/e2e/pulls/8/reviews';
    const sent = await fakePrResponse(url, { method: 'POST', ...auth('fake-2'), body: JSON.stringify({ event: 'APPROVE' }) });
    expect(sent.status).toBe(200);
    expect(((await sent.json()) as { user: { login: string } }).user.login).toBe('octo-fake');
    const list = parseReviews(await (await fakePrResponse(url, auth('fake-2'))).json());
    expect(list.at(-1)).toMatchObject({ login: 'octo-fake', state: 'approved' });
    expect((await fakePrResponse(url, { method: 'POST', ...auth('fake-readonly'), body: '{}' })).status).toBe(403);
    expect((await fakePrResponse(url, auth('fake-bad'))).status).toBe(401);
  });
});
