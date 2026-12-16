/**
 * Track › revisión de PRs: GitHub de mentira (FLEET_FAKE=1 y un token "fake…"), con las mismas formas que la API
 * REST, así los parsers de verdad se ejercitan en los e2e. Cualquier repo y número tienen un PR con dos archivos;
 * las reviews, las respuestas y los hilos resueltos quedan en memoria del proceso, por token (cada e2e conecta el
 * suyo, así los tests en paralelo no se pisan). "fake-bad" responde 401; un token con "readonly" no puede enviar
 * reviews, responder ni resolver (403, o FORBIDDEN en GraphQL, como un token fine-grained sin escritura). Server-only.
 */

const SHA = '6dcb09b5b57875f334f61aebed695e2e4193db5e';

const DIFF = [
  'diff --git a/src/auth/redirect.ts b/src/auth/redirect.ts',
  'index 3b18e51..a9c4f2d 100644',
  '--- a/src/auth/redirect.ts',
  '+++ b/src/auth/redirect.ts',
  '@@ -1,7 +1,9 @@',
  " import { session } from './session';",
  ' ',
  ' export function nextUrl(from: string | null): string {',
  "-  return from ?? '/login';",
  "+  if (!from || from.startsWith('/login')) return '/home';",
  "+  // Never send someone back to the sign-in page after signing in.",
  '+  return from;',
  ' }',
  ' ',
  ' export const HOME = session.home;',
  'diff --git a/src/auth/redirect.test.ts b/src/auth/redirect.test.ts',
  'new file mode 100644',
  'index 0000000..5f2c7e1',
  '--- /dev/null',
  '+++ b/src/auth/redirect.test.ts',
  '@@ -0,0 +1,6 @@',
  "+import { nextUrl } from './redirect';",
  '+',
  "+test('does not loop back to login', () => {",
  "+  expect(nextUrl('/login?next=/login')).toBe('/home');",
  "+  expect(nextUrl('/settings')).toBe('/settings');",
  '+});',
  '',
].join('\n');

type Obj = Record<string, unknown>;
const submitted = new Map<string, Obj[]>();
const submittedComments = new Map<string, Obj[]>();
/** Hilos resueltos por token (la mutación de GraphQL no dice de qué PR es el hilo). */
const resolvedThreads = new Map<string, Set<number>>();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-ratelimit-remaining': '4999' } });
}

function at(min: number): string {
  return new Date(Date.now() - min * 60_000).toISOString();
}

function commentsOf(key: string): Obj[] {
  return [
    { id: 2, user: { login: 'hubot' }, path: 'src/auth/redirect.ts', line: 4, side: 'RIGHT', body: 'Should /login/reset also go home?', created_at: at(29) },
    { id: 3, user: { login: 'hubot' }, path: 'src/auth/redirect.ts', line: null, side: 'RIGHT', body: 'Outdated comment.', created_at: at(60) },
    ...(submittedComments.get(key) ?? []),
  ];
}

function threadNode(token: string, viewerCanWrite: boolean, rootId: number) {
  const resolved = resolvedThreads.get(token)?.has(rootId) ?? false;
  return {
    id: `PRRT_fake${rootId}`,
    isResolved: resolved,
    viewerCanResolve: viewerCanWrite && !resolved,
    viewerCanUnresolve: viewerCanWrite && resolved,
    comments: { nodes: [{ databaseId: rootId }] },
  };
}

/** GraphQL: los hilos del PR y resolver o reabrir uno. Las variables dicen qué PR (owner, name, number). */
function fakeGraphql(token: string, init: RequestInit, readonly: boolean): Response {
  const { query = '', variables = {} } = JSON.parse(String(init.body ?? '{}')) as { query?: string; variables?: Obj };
  const forbidden = { data: null, errors: [{ type: 'FORBIDDEN', message: 'Resource not accessible by personal access token' }] };
  if (/resolveReviewThread|unresolveReviewThread/.test(query)) {
    if (readonly) return json(forbidden);
    const m = /^PRRT_fake(\d+)$/.exec(String(variables.threadId ?? ''));
    if (!m) return json({ data: null, errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a node' }] });
    const set = resolvedThreads.get(token) ?? new Set<number>();
    const unresolve = query.includes('unresolveReviewThread');
    if (unresolve) set.delete(Number(m[1]));
    else set.add(Number(m[1]));
    resolvedThreads.set(token, set);
    const thread = threadNode(token, true, Number(m[1]));
    return json({ data: { [unresolve ? 'unresolveReviewThread' : 'resolveReviewThread']: { thread } } });
  }
  const key = `${token}|${String(variables.owner)}/${String(variables.name)}#${String(variables.number)}`;
  const roots = commentsOf(key)
    .filter((c) => !c.in_reply_to_id)
    .map((c) => Number(c.id));
  return json({ data: { repository: { pullRequest: { reviewThreads: { nodes: roots.map((id) => threadNode(token, !readonly, id)) } } } } });
}

export async function fakePrResponse(url: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = (headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (token === 'fake-bad') return json({ message: 'Bad credentials' }, 401);
  const readonly = token.includes('readonly');
  const viewer = token.includes('org') ? 'acme-bot' : 'octo-fake';
  const u = new URL(url);
  if (u.hostname === 'api.github.com' && u.pathname === '/graphql' && init.method === 'POST') return fakeGraphql(token, init, readonly);
  const m = /^\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)(\/reviews|\/comments|\/comments\/(\d+)\/replies)?$/.exec(u.pathname);
  if (u.hostname !== 'api.github.com' || !m) return json({ message: 'Not Found' }, 404);
  const [, owner, name, num, tail, replyTo] = m;
  const repo = `${owner}/${name}`;
  const key = `${token}|${repo}#${num}`;
  if (!tail) {
    if ((headers.get('accept') ?? '').includes('diff')) return new Response(DIFF, { status: 200, headers: { 'content-type': 'text/plain' } });
    return json({
      number: Number(num),
      title: 'Fix login redirect loop',
      html_url: `https://github.com/${repo}/pull/${num}`,
      state: 'open',
      draft: false,
      merged: false,
      user: { login: 'octocat' },
      head: { sha: SHA, ref: 'octocat/fix-login' },
      base: { ref: 'main' },
      additions: 9,
      deletions: 1,
      changed_files: 2,
    });
  }
  if (replyTo) {
    if (readonly) return json({ message: 'Resource not accessible by personal access token' }, 403);
    const root = commentsOf(key).find((c) => Number(c.id) === Number(replyTo) && !c.in_reply_to_id);
    if (!root) return json({ message: 'Not Found' }, 404);
    const body = JSON.parse(String(init.body ?? '{}')) as { body?: string };
    const comments = submittedComments.get(key) ?? [];
    const reply = { id: 7000 + comments.length, user: { login: viewer }, path: root.path, line: root.line, side: root.side, body: body.body ?? '', in_reply_to_id: root.id, created_at: new Date().toISOString() };
    comments.push(reply);
    submittedComments.set(key, comments);
    return json(reply, 201);
  }
  if (tail === '/reviews' && (init.method ?? 'GET') === 'POST') {
    if (readonly) return json({ message: 'Resource not accessible by personal access token' }, 403);
    const body = JSON.parse(String(init.body ?? '{}')) as { event?: string; body?: string; comments?: Obj[] };
    const state = body.event === 'APPROVE' ? 'APPROVED' : body.event === 'REQUEST_CHANGES' ? 'CHANGES_REQUESTED' : 'COMMENTED';
    const list = submitted.get(key) ?? [];
    const review = { id: 9000 + list.length, user: { login: viewer }, state, body: body.body ?? '', submitted_at: new Date().toISOString(), commit_id: SHA };
    list.push(review);
    submitted.set(key, list);
    const comments = submittedComments.get(key) ?? [];
    for (const c of body.comments ?? []) comments.push({ id: 7000 + comments.length, user: { login: viewer }, created_at: new Date().toISOString(), ...c });
    submittedComments.set(key, comments);
    return json(review);
  }
  if (tail === '/reviews') {
    return json([{ id: 1, user: { login: 'hubot' }, state: 'COMMENTED', body: 'Looks close. One question on the redirect.', submitted_at: at(30) }, ...(submitted.get(key) ?? [])]);
  }
  return json(commentsOf(key));
}
