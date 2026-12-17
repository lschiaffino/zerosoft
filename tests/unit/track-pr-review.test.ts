import { describe, expect, it } from 'vitest';
import { parsePatch } from '@/lib/crew/types';
import {
  THREADS_QUERY,
  RESOLVE_MUTATION,
  UNRESOLVE_MUTATION,
  clipPatch,
  diffTokens,
  graphqlErrorOf,
  isThreadId,
  lineKey,
  linkStateOf,
  parsePrMeta,
  parseReviewComments,
  parseReviewThreads,
  parseReviews,
  parseThreadMutation,
  pickConnection,
  reviewPayload,
  reviewStateOf,
  splitRows,
  lineNoDigits,
  splitSuggestions,
  suggestionBlock,
  mergeBlockOf,
  mergeMethodsOf,
  suggestionOf,
  applySuggestionText,
  applySuggestionEdits,
  batchCommitMessage,
  blobModeOf,
  groupSuggestionEdits,
} from '@/lib/track-pr-review-core';
import { fakePrResponse } from '@/lib/track-pr-review-fake';
import { langFromPath, tokenizeCode, highlightCode } from '@/lib/track-highlight';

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

describe('hilos: responder, resolver y cambios sugeridos', () => {
  it('las respuestas van con su primer comentario aunque line venga vacía; un primero fuera del diff no', () => {
    const comments = parseReviewComments([
      { id: 1, user: { login: 'a' }, path: 'src/a.ts', line: 4, side: 'RIGHT', body: 'why?' },
      { id: 2, user: { login: 'b' }, path: 'src/a.ts', line: null, in_reply_to_id: 1, body: 'because' },
      { id: 3, user: { login: 'a' }, path: 'src/a.ts', line: null, body: 'outdated' },
    ]);
    expect(comments.map((c) => [c.id, c.replyTo])).toEqual([
      [1, null],
      [2, 1],
    ]);
  });

  it('el estado de los hilos por id del primer comentario, y lo que devuelven las mutaciones', () => {
    const threads = parseReviewThreads({
      data: {
        repository: {
          pullRequest: {
            reviewThreads: {
              nodes: [
                { id: 'PRRT_abc', isResolved: true, viewerCanResolve: false, viewerCanUnresolve: true, comments: { nodes: [{ databaseId: 11 }] } },
                { id: 'bad id!', isResolved: false, comments: { nodes: [{ databaseId: 12 }] } },
                { id: 'PRRT_def', isResolved: false, comments: { nodes: [] } },
              ],
            },
          },
        },
      },
    });
    expect(threads).toEqual({ '11': { threadId: 'PRRT_abc', resolved: true, canResolve: false, canUnresolve: true } });
    expect(parseReviewThreads({ data: null, errors: [{}] })).toEqual({});
    expect(parseThreadMutation({ data: { unresolveReviewThread: { thread: { id: 'PRRT_abc', isResolved: false, viewerCanResolve: true } } } })).toEqual({
      threadId: 'PRRT_abc',
      resolved: false,
      canResolve: true,
      canUnresolve: false,
    });
    expect(parseThreadMutation({ errors: [] })).toBeNull();
    expect(isThreadId('PRRT_kwDOAbc123')).toBe(true);
    expect(isThreadId('x')).toBe(false);
    expect(isThreadId('a b c d')).toBe(false);
  });

  it('errores de GraphQL (llegan con 200) a códigos de Track', () => {
    expect(graphqlErrorOf({ data: {} })).toBeNull();
    expect(graphqlErrorOf({ errors: [{ type: 'FORBIDDEN', message: 'x' }] })).toBe('github_no_write');
    expect(graphqlErrorOf({ errors: [{ message: 'Resource not accessible by personal access token' }] })).toBe('github_no_write');
    expect(graphqlErrorOf({ errors: [{ type: 'NOT_FOUND' }] })).toBe('pr_not_found');
    expect(graphqlErrorOf({ errors: [{ type: 'RATE_LIMITED' }] })).toBe('github_rate_limited');
    expect(graphqlErrorOf({ errors: [{ message: 'boom' }] })).toBe('github_error');
  });

  it('un cambio sugerido se escribe como GitHub y se parte del texto alrededor', () => {
    const block = suggestionBlock("  return '/home';");
    expect(block).toBe("```suggestion\n  return '/home';\n```");
    expect(splitSuggestions(`Maybe:\n${block}\nThoughts?`)).toEqual([
      { kind: 'text', text: 'Maybe:' },
      { kind: 'suggestion', text: "  return '/home';" },
      { kind: 'text', text: 'Thoughts?' },
    ]);
    // Una sugerencia vacía borra la línea; un bloque de otro lenguaje es texto.
    expect(splitSuggestions('```suggestion\n```')).toEqual([{ kind: 'suggestion', text: '' }]);
    expect(splitSuggestions('```ts\nx\n```')).toEqual([{ kind: 'text', text: '```ts\nx\n```' }]);
    expect(splitSuggestions('plain')).toEqual([{ kind: 'text', text: 'plain' }]);
  });

  it('el GitHub falso: responder, resolver y reabrir; solo lectura recibe 403 y FORBIDDEN', async () => {
    const base = 'https://api.github.com/repos/acme/e2e/pulls/9';
    const gql = (token: string, query: string, variables: Record<string, unknown>) =>
      fakePrResponse('https://api.github.com/graphql', { method: 'POST', ...auth(token), body: JSON.stringify({ query, variables }) }).then((r) => r.json());
    const vars = { owner: 'acme', name: 'e2e', number: 9 };
    const threads = parseReviewThreads(await gql('fake-t', THREADS_QUERY, vars));
    expect(threads['2']).toMatchObject({ resolved: false, canResolve: true });
    // Responder: queda en la lista como respuesta del primero.
    const sent = await fakePrResponse(`${base}/comments/2/replies`, { method: 'POST', ...auth('fake-t'), body: JSON.stringify({ body: 'Yes' }) });
    expect(sent.status).toBe(201);
    const comments = parseReviewComments(await (await fakePrResponse(`${base}/comments`, auth('fake-t'))).json());
    expect(comments.find((c) => c.body === 'Yes')).toMatchObject({ replyTo: 2, line: 4, login: 'octo-fake' });
    expect((await fakePrResponse(`${base}/comments/999/replies`, { method: 'POST', ...auth('fake-t'), body: '{}' })).status).toBe(404);
    // Resolver y reabrir.
    expect(parseThreadMutation(await gql('fake-t', RESOLVE_MUTATION, { threadId: threads['2'].threadId }))).toMatchObject({ resolved: true, canUnresolve: true });
    expect(parseReviewThreads(await gql('fake-t', THREADS_QUERY, vars))['2'].resolved).toBe(true);
    expect(parseThreadMutation(await gql('fake-t', UNRESOLVE_MUTATION, { threadId: threads['2'].threadId }))).toMatchObject({ resolved: false });
    // Otro token no ve lo resuelto por este (cada e2e tiene el suyo).
    expect(parseReviewThreads(await gql('fake-other', THREADS_QUERY, vars))['2'].resolved).toBe(false);
    // Solo lectura: sin botón (viewerCanResolve false), 403 al responder y FORBIDDEN al resolver.
    expect(parseReviewThreads(await gql('fake-readonly', THREADS_QUERY, vars))['2'].canResolve).toBe(false);
    expect((await fakePrResponse(`${base}/comments/2/replies`, { method: 'POST', ...auth('fake-readonly'), body: '{}' })).status).toBe(403);
    expect(graphqlErrorOf(await gql('fake-readonly', RESOLVE_MUTATION, { threadId: 'PRRT_fake2' }))).toBe('github_no_write');
  });
});

describe('vista dividida del diff', () => {
  const patch = [
    'diff --git a/a.ts b/a.ts',
    '--- a/a.ts',
    '+++ b/a.ts',
    '@@ -1,6 +1,6 @@',
    ' uno',
    '-dos',
    '-tres',
    '+DOS',
    ' cuatro',
    '+nueva',
    ' cinco',
    '-seis',
    '+SEIS',
    '+siete',
    '',
  ].join('\n');
  const rows = splitRows(parsePatch(patch)[0].lines);
  const show = (l: { text: string; oldNo: number | null; newNo: number | null } | null) => (l ? `${l.text}@${l.oldNo ?? '-'}/${l.newNo ?? '-'}` : '·');

  it('el contexto va a los dos lados y las quitadas se aparean con las agregadas que siguen', () => {
    expect(rows.map((r) => (r.kind === 'hunk' ? 'hunk' : `${show(r.left)} | ${show(r.right)}`))).toEqual([
      'hunk',
      'uno@1/1 | uno@1/1',
      'dos@2/- | DOS@-/2',
      'tres@3/- | ·',
      'cuatro@4/3 | cuatro@4/3',
      '· | nueva@-/4',
      'cinco@5/5 | cinco@5/5',
      'seis@6/- | SEIS@-/6',
      '· | siete@-/7',
    ]);
  });

  it('una quitada después de agregadas empieza otra tanda', () => {
    const lines = [
      { kind: 'add' as const, text: 'a', oldNo: null, newNo: 1 },
      { kind: 'del' as const, text: 'b', oldNo: 1, newNo: null },
      { kind: 'add' as const, text: 'c', oldNo: null, newNo: 2 },
    ];
    expect(splitRows(lines).map((r) => (r.kind === 'pair' ? `${r.left?.text ?? '·'}|${r.right?.text ?? '·'}` : 'hunk'))).toEqual(['·|a', 'b|c']);
  });

  it('la columna de números mide las cifras del número más largo, con un mínimo de dos', () => {
    const at = (oldNo: number | null, newNo: number | null) => ({ kind: 'ctx' as const, text: '', oldNo, newNo });
    expect(lineNoDigits([at(1, 1), at(2, 2)])).toBe(2);
    expect(lineNoDigits([{ kind: 'hunk' as const, text: '@@', oldNo: null, newNo: null }, at(98, 1203)])).toBe(4);
    expect(lineNoDigits([at(10450, null)])).toBe(5);
    expect(lineNoDigits([])).toBe(2);
  });
});

describe('resaltado de sintaxis del diff', () => {
  it('el lenguaje sale de la extensión; lo desconocido va sin color', () => {
    expect(langFromPath('src/auth/redirect.ts')).toBe('ts');
    expect(langFromPath('app/Page.TSX')).toBe('ts');
    expect(langFromPath('scripts/build.py')).toBe('python');
    expect(langFromPath('android/Main.kt')).toBe('clike');
    expect(langFromPath('.github/workflows/ci.yml')).toBe('yaml');
    expect(langFromPath('Dockerfile')).toBe('sh');
    expect(langFromPath('README')).toBeNull();
    expect(langFromPath('notes.txt')).toBeNull();
    expect(diffTokens('notes.txt', parsePatch('diff --git a/notes.txt b/notes.txt\n@@ -1 +1 @@\n-a\n+b\n')[0].lines)).toBeNull();
  });

  it('marca palabras clave, strings, números y comentarios sin cambiar el texto', () => {
    const src = "const n = 42; // hola\nreturn '/home';";
    const toks = tokenizeCode(src, 'ts');
    expect(toks.map((t) => t.text).join('')).toBe(src);
    expect(toks.filter((t) => t.kind).map((t) => `${t.kind}:${t.text}`)).toEqual(['k:const', 'n:42', 'c:// hola', 'k:return', "s:'/home'"]);
    // El HTML de los bloques de código de Track sigue igual.
    expect(highlightCode('if (a < 1) x', 'js')).toBe('<span class="tk-k">if</span> (a &lt; <span class="tk-n">1</span>) x');
  });

  it('un comentario de varias líneas queda marcado en cada línea, por lado y por bloque', () => {
    const patch = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,3 +1,4 @@',
      ' /* empieza',
      '-   viejo */',
      '+   nuevo',
      '+   fin */',
      ' const x = 1;',
      '@@ -10,1 +11,1 @@',
      '-let y = 2;',
      '+let y = 3;',
      '',
    ].join('\n');
    const lines = parsePatch(patch)[0].lines;
    const toks = diffTokens('src/a.ts', lines)!;
    const kinds = lines.map((l, i) => `${l.kind}:${(toks[i] ?? []).map((t) => t.kind ?? '-').join('')}`);
    expect(kinds).toEqual(['hunk:', 'ctx:c', 'del:c', 'add:c', 'add:c', 'ctx:k-n-', 'hunk:', 'del:k-n-', 'add:k-n-']);
    // Cada línea conserva su texto exacto.
    lines.forEach((l, i) => {
      if (toks[i]) expect(toks[i]!.map((t) => t.text).join('')).toBe(l.text);
    });
  });
});

describe('mergear el PR desde el tracker', () => {
  it('el estado de merge de GitHub y por qué no se puede', () => {
    expect(parsePrMeta('acme/web', { number: 1, state: 'open', mergeable_state: 'dirty' })?.mergeState).toBe('dirty');
    expect(parsePrMeta('acme/web', { number: 1, state: 'open', mergeable_state: 'raro' })?.mergeState).toBe('unknown');
    expect(parsePrMeta('acme/web', { number: 1, state: 'open' })?.mergeState).toBe('unknown');
    const open = { state: 'open' as const, draft: false };
    expect(mergeBlockOf({ ...open, mergeState: 'clean' })).toBeNull();
    expect(mergeBlockOf({ ...open, mergeState: 'blocked' })).toBeNull();
    expect(mergeBlockOf({ ...open, mergeState: 'unknown' })).toBeNull();
    expect(mergeBlockOf({ ...open, mergeState: 'dirty' })).toBe('conflicts');
    expect(mergeBlockOf({ ...open, draft: true, mergeState: 'clean' })).toBe('draft');
    expect(mergeBlockOf({ state: 'merged', draft: false, mergeState: 'clean' })).toBe('closed');
  });

  it('las formas que permite el repo; sin datos, las tres', () => {
    expect(mergeMethodsOf({ allow_merge_commit: false, allow_squash_merge: true, allow_rebase_merge: false })).toEqual(['squash']);
    expect(mergeMethodsOf({ allow_merge_commit: true, allow_squash_merge: true })).toEqual(['merge', 'squash', 'rebase']);
    expect(mergeMethodsOf(null)).toEqual(['merge', 'squash', 'rebase']);
    expect(mergeMethodsOf({ allow_merge_commit: false, allow_squash_merge: false, allow_rebase_merge: false })).toEqual(['merge', 'squash', 'rebase']);
  });

  it('el GitHub falso: mergea una vez, respeta la forma, el sha, los conflictos y el solo lectura', async () => {
    const put = (token: string, num: number, body: Record<string, unknown>) =>
      fakePrResponse(`https://api.github.com/repos/acme/e2e/pulls/${num}/merge`, { method: 'PUT', ...auth(token), body: JSON.stringify(body) });
    const meta = async (token: string, num: number) => parsePrMeta('acme/e2e', await (await fakePrResponse(`https://api.github.com/repos/acme/e2e/pulls/${num}`, auth(token))).json());
    expect((await meta('fake-m', 20))?.mergeState).toBe('clean');
    expect((await put('fake-m', 20, { merge_method: 'squash', sha: 'f'.repeat(40) })).status).toBe(409);
    expect((await put('fake-m', 20, { merge_method: 'squash' })).status).toBe(200);
    expect((await meta('fake-m', 20))?.state).toBe('merged');
    expect((await put('fake-m', 20, { merge_method: 'squash' })).status).toBe(405);
    expect((await meta('fake-other-m', 20))?.state).toBe('open');
    expect((await put('fake-readonly', 20, {})).status).toBe(403);
    expect((await meta('fake-conflict', 20))?.mergeState).toBe('dirty');
    expect((await put('fake-conflict', 20, {})).status).toBe(405);
    expect((await put('fake-squashonly', 21, { merge_method: 'merge' })).status).toBe(405);
    const repo = await (await fakePrResponse('https://api.github.com/repos/acme/e2e', auth('fake-squashonly'))).json();
    expect(mergeMethodsOf(repo)).toEqual(['squash']);
  });

  it('aplicar una sugerencia: una sola por comentario, las líneas comentadas, con los fines de línea del archivo', () => {
    expect(suggestionOf('Try:\n```suggestion\nreturn x;\n```')).toBe('return x;');
    expect(suggestionOf('```suggestion\n```')).toBe('');
    expect(suggestionOf('no code')).toBeNull();
    expect(suggestionOf('```suggestion\na\n```\n```suggestion\nb\n```')).toBeNull();
    const file = 'a\nb\nc\nd\n';
    expect(applySuggestionText(file, 2, 2, 'B')).toBe('a\nB\nc\nd\n');
    expect(applySuggestionText(file, 2, 3, 'X\nY\nZ')).toBe('a\nX\nY\nZ\nd\n');
    expect(applySuggestionText(file, 1, 1, '')).toBe('b\nc\nd\n');
    expect(applySuggestionText('a\r\nb\r\n', 2, 2, 'B')).toBe('a\r\nB\r\n');
    expect(applySuggestionText('a\nb', 2, 2, 'B')).toBe('a\nB');
    expect(applySuggestionText(file, 5, 5, 'x')).toBeNull();
    expect(applySuggestionText(file, 3, 2, 'x')).toBeNull();
    const [multi] = parseReviewComments([{ id: 1, path: 'a.ts', line: 6, start_line: 4, side: 'RIGHT', body: 'x' }]);
    expect(multi.startLine).toBe(4);
    const [single] = parseReviewComments([{ id: 1, path: 'a.ts', line: 6, start_line: null, side: 'RIGHT', body: 'x' }]);
    expect(single.startLine).toBeNull();
  });

  it('el GitHub falso: la rama del PR se lee y se cambia con el blob sha de ahora, y la cabeza se mueve', async () => {
    const url = 'https://api.github.com/repos/acme/e2e/contents/src/auth/redirect.ts';
    const got = (await (await fakePrResponse(`${url}?ref=octocat/fix-login`, auth('fake-apply'))).json()) as { content: string; sha: string };
    const text = Buffer.from(got.content, 'base64').toString('utf8');
    expect(text.split('\n')[3]).toBe("  if (!from || from.startsWith('/login')) return '/home';");
    const next = applySuggestionText(text, 4, 4, "  if (!from) return '/home';")!;
    const put = (sha: string, token = 'fake-apply') =>
      fakePrResponse(url, { method: 'PUT', ...auth(token), body: JSON.stringify({ message: 'Apply', content: Buffer.from(next).toString('base64'), sha, branch: 'octocat/fix-login' }) });
    expect((await put(got.sha, 'fake-readonly')).status).toBe(403);
    expect((await put('0'.repeat(40))).status).toBe(409);
    const before = parsePrMeta('acme/e2e', await (await fakePrResponse('https://api.github.com/repos/acme/e2e/pulls/5', auth('fake-apply'))).json());
    const res = await put(got.sha);
    expect(res.status).toBe(200);
    const after = parsePrMeta('acme/e2e', await (await fakePrResponse('https://api.github.com/repos/acme/e2e/pulls/5', auth('fake-apply'))).json());
    expect(after?.headSha).not.toBe(before?.headSha);
    expect(after?.headRepo).toBe('acme/e2e');
    expect(((await res.json()) as { commit: { sha: string } }).commit.sha).toBe(after?.headSha);
    // El mismo blob sha ya no sirve: el archivo cambió.
    expect((await put(got.sha)).status).toBe(409);
  });

  it('una tanda de sugerencias: por archivo de abajo hacia arriba, sin líneas pisadas, en un solo texto', () => {
    const e = (path: string, start: number, end: number, text: string) => ({ path, start, end, text });
    const groups = groupSuggestionEdits([e('a.ts', 1, 1, 'A'), e('b.ts', 2, 2, 'B'), e('a.ts', 3, 4, 'CD')])!;
    expect([...groups.keys()]).toEqual(['a.ts', 'b.ts']);
    expect(groups.get('a.ts')!.map((x) => x.start)).toEqual([3, 1]);
    expect(applySuggestionEdits('a\nb\nc\nd\ne\n', groups.get('a.ts')!)).toBe('A\nb\nCD\ne\n');
    // Dos que tocan la misma línea (o rangos que se cruzan) no van juntas; pegadas sí.
    expect(groupSuggestionEdits([e('a.ts', 2, 3, 'x'), e('a.ts', 3, 3, 'y')])).toBeNull();
    expect(groupSuggestionEdits([e('a.ts', 2, 2, 'x'), e('a.ts', 2, 2, 'y')])).toBeNull();
    expect(groupSuggestionEdits([e('a.ts', 2, 2, 'x'), e('a.ts', 3, 3, 'y')])).not.toBeNull();
    // Una que agrega líneas no corre a la de arriba.
    const grown = groupSuggestionEdits([e('a.ts', 1, 1, 'A'), e('a.ts', 2, 2, 'B1\nB2\nB3')])!.get('a.ts')!;
    expect(applySuggestionEdits('a\nb\nc\n', grown)).toBe('A\nB1\nB2\nB3\nc\n');
    expect(applySuggestionEdits('a\n', [e('a.ts', 4, 4, 'x')])).toBeNull();
    expect(blobModeOf('100644')).toBe('100644');
    expect(blobModeOf('100755')).toBe('100755');
    expect(blobModeOf('120000')).toBeNull();
    expect(blobModeOf(undefined)).toBeNull();
    expect(batchCommitMessage(3, ['hubot', 'octo', 'hubot'])).toBe('Apply 3 suggestions from code review\n\nSuggested by @hubot, @octo');
    expect(batchCommitMessage(1, [''])).toBe('Apply suggestion from code review');
  });

  it('el GitHub falso: una tanda arma árbol y commit, conserva el modo y solo avanza la rama desde la cabeza', async () => {
    const api = 'https://api.github.com/repos/acme/e2e';
    const token = 'fake-batch';
    const call = async (path: string, method = 'GET', body?: unknown) => {
      const res = await fakePrResponse(`${api}${path}`, { method, ...auth(token), body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    const head = parsePrMeta('acme/e2e', (await call('/pulls/5')).body)!.headSha;
    const commit = await call(`/git/commits/${head}`);
    const root = (commit.body.tree as { sha: string }).sha;
    const rootTree = (await call(`/git/trees/${root}`)).body.tree as Array<{ path: string; sha: string; type: string }>;
    expect(rootTree.map((x) => [x.path, x.type])).toEqual([['src', 'tree']]);
    const auth2 = (await call(`/git/trees/${rootTree[0].sha}`)).body.tree as Array<{ path: string; sha: string }>;
    const files = (await call(`/git/trees/${auth2[0].sha}`)).body.tree as Array<{ path: string; mode: string }>;
    expect(Object.fromEntries(files.map((f) => [f.path, f.mode]))).toEqual({ 'redirect.ts': '100644', 'redirect.test.ts': '100755' });
    // Un modo distinto del que tenía el archivo no pasa (el fake lo exige para probar que se conserva).
    expect((await call('/git/trees', 'POST', { base_tree: root, tree: [{ path: 'src/auth/redirect.test.ts', mode: '100644', type: 'blob', content: 'x' }] })).status).toBe(422);
    const tree = await call('/git/trees', 'POST', {
      base_tree: root,
      tree: [
        { path: 'src/auth/redirect.ts', mode: '100644', type: 'blob', content: 'one\n' },
        { path: 'src/auth/redirect.test.ts', mode: '100755', type: 'blob', content: 'two\n' },
      ],
    });
    expect(tree.status).toBe(201);
    const made = await call('/git/commits', 'POST', { message: 'Apply 2 suggestions from code review', tree: tree.body.sha, parents: [head] });
    expect(made.status).toBe(201);
    const sha = String(made.body.sha);
    expect((await call('/git/refs/heads/octocat/fix-login', 'PATCH', { sha: '0'.repeat(40), force: false })).status).toBe(422);
    expect((await call('/git/refs/heads/octocat/fix-login', 'PATCH', { sha, force: false })).status).toBe(200);
    expect(parsePrMeta('acme/e2e', (await call('/pulls/5')).body)!.headSha).toBe(sha);
    const read = async (path: string) => Buffer.from(String((await call(`/contents/${path}`)).body.content), 'base64').toString('utf8');
    expect(await read('src/auth/redirect.ts')).toBe('one\n');
    expect(await read('src/auth/redirect.test.ts')).toBe('two\n');
    // Otro commit desde la cabeza vieja ya no avanza la rama: no es fast-forward.
    const stale = await call('/git/commits', 'POST', { message: 'x', tree: tree.body.sha, parents: [head] });
    expect((await call('/git/refs/heads/octocat/fix-login', 'PATCH', { sha: stale.body.sha, force: false })).status).toBe(422);
    // Sin escritura, el árbol no se crea.
    const ro = await fakePrResponse(`${api}/git/trees`, { method: 'POST', ...auth('fake-readonly-batch'), body: JSON.stringify({ base_tree: 'tree.', tree: [] }) });
    expect(ro.status).toBe(403);
  });
});
