/**
 * Track › revisión de PRs: GitHub de mentira (FLEET_FAKE=1 y un token "fake…"), con las mismas formas que la API
 * REST, así los parsers de verdad se ejercitan en los e2e. Cualquier repo y número tienen un PR con dos archivos;
 * las reviews, las respuestas y los hilos resueltos quedan en memoria del proceso, por token (cada e2e conecta el
 * suyo, así los tests en paralelo no se pisan). "fake-bad" responde 401; un token con "readonly" no puede enviar
 * reviews, responder ni resolver (403, o FORBIDDEN en GraphQL, como un token fine-grained sin escritura). Server-only.
 *
 * Mergear (PUT …/merge): queda mergeado para ese token. Con "conflict" en el token el PR tiene conflictos
 * (mergeable_state dirty, y el merge responde 405); con "squashonly" el repo solo permite squash (y un merge de
 * otra forma responde 405, como GitHub); un sha que no es el de la cabeza responde 409.
 *
 * Paginado como GitHub: las listas REST respetan per_page (30 por defecto, 100 como máximo) y page, con el header
 * Link (rel="next" y rel="last"); los hilos de GraphQL respetan first y after. Con "busy" en el token el PR tiene
 * 150 comentarios más (hilos 10000…10149) y 120 reviews más, para probar PRs con más de una página.
 *
 * Aplicar sugerencias (GET y PUT …/contents/{path}): los archivos de la rama del PR salen del diff; un PUT con el
 * blob sha de ahora guarda el archivo nuevo y mueve la cabeza del PR (otro sha), por token y repo. Un blob sha viejo
 * responde 409, como GitHub.
 *
 * Tandas de sugerencias (API de datos de git): GET …/git/commits/{sha} da el árbol de la cabeza, GET …/git/trees/{sha}
 * las carpetas y archivos del diff (el test es ejecutable, 100755, para ver que el modo se conserva: un árbol nuevo con
 * otro modo responde 422), POST …/git/trees y …/git/commits arman el commit y PATCH …/git/refs/heads/{rama} lo pone
 * en la rama solo si su padre es la cabeza de ahora (si no, 422 como un push que no es fast-forward).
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
/** PRs mergeados desde el tracker, por token y PR: el método con el que se mergearon. */
const mergedPrs = new Map<string, string>();
/** Archivos de la rama cambiados por sugerencias aplicadas, por token y repo (y path), y cuántos commits van. */
const branchFiles = new Map<string, string>();
const branchCommits = new Map<string, number>();
const branchHeads = new Map<string, string>();
/** Modo de git de los archivos del diff en la rama. */
const FILE_MODES: Record<string, string> = { 'src/auth/redirect.ts': '100644', 'src/auth/redirect.test.ts': '100755' };
/** Árboles y commits armados por una tanda y todavía sin rama (por token y repo), con los archivos que cambian. */
const pendingTrees = new Map<string, Record<string, string>>();
const pendingCommits = new Map<string, { parent: string; files: Record<string, string>; message: string }>();
let pendingSeq = 0;

/** El archivo como queda en la rama del PR según el diff (contexto y líneas agregadas), o null si no está. */
function headFileOf(path: string): string | null {
  const lines: string[] = [];
  let inFile = false;
  let found = false;
  for (const l of DIFF.split('\n')) {
    if (l.startsWith('diff --git ')) {
      inFile = l.endsWith(` b/${path}`);
      found ||= inFile;
    } else if (!inFile || l.startsWith('+++') || l.startsWith('---') || l.startsWith('@@') || l.startsWith('index ') || l.startsWith('new file')) continue;
    else if (l.startsWith('+') || l.startsWith(' ')) lines.push(l.slice(1));
  }
  return found ? `${lines.join('\n')}\n` : null;
}

/** Un blob sha de mentira que cambia con el contenido (40 hex, como los de git). */
function blobSha(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, '0').repeat(5);
}

/** La cabeza del PR: la de siempre, o una nueva por cada sugerencia aplicada en ese repo con ese token. */
function headShaOf(token: string, repo: string): string {
  return branchHeads.get(`${token}|${repo}`) ?? SHA;
}

/** Un commit nuevo en la rama: cuenta uno más y la cabeza pasa a ser el sha dado (o uno armado con la cuenta). */
function moveHead(token: string, repo: string, sha?: string): string {
  const key = `${token}|${repo}`;
  const n = (branchCommits.get(key) ?? 0) + 1;
  branchCommits.set(key, n);
  const head = sha ?? `${String(n).padStart(2, '0')}${SHA.slice(2)}`;
  branchHeads.set(key, head);
  return head;
}

function fakeContents(token: string, repo: string, path: string, init: RequestInit, readonly: boolean): Response {
  const fileKey = `${token}|${repo}|${path}`;
  const current = branchFiles.get(fileKey) ?? headFileOf(path);
  if (current === null) return json({ message: 'Not Found' }, 404);
  if ((init.method ?? 'GET') === 'GET') {
    return json({ type: 'file', path, encoding: 'base64', content: Buffer.from(current).toString('base64'), sha: blobSha(current) });
  }
  if (init.method !== 'PUT') return json({ message: 'Not Found' }, 404);
  if (readonly) return json({ message: 'Resource not accessible by personal access token' }, 403);
  const body = JSON.parse(String(init.body ?? '{}')) as { content?: string; sha?: string; message?: string; branch?: string };
  if (body.sha !== blobSha(current)) return json({ message: `${path} does not match ${body.sha ?? ''}` }, 409);
  if (!body.message || !body.branch || typeof body.content !== 'string') return json({ message: 'Invalid request' }, 422);
  const next = Buffer.from(body.content, 'base64').toString('utf8');
  branchFiles.set(fileKey, next);
  return json({ content: { path, sha: blobSha(next) }, commit: { sha: moveHead(token, repo), message: body.message } }, 200);
}

/** El árbol de una carpeta de la rama: sus subcarpetas y archivos (con su modo), salidos de los paths del diff. */
function treeEntries(dir: string): Obj[] {
  const prefix = dir ? `${dir}/` : '';
  const seen = new Map<string, Obj>();
  for (const path of Object.keys(FILE_MODES)) {
    if (!path.startsWith(prefix)) continue;
    const rest = path.slice(prefix.length);
    const name = rest.split('/')[0];
    const sub = `${prefix}${name}`;
    if (rest.includes('/')) seen.set(name, { path: name, mode: '040000', type: 'tree', sha: `tree.${Buffer.from(sub).toString('hex')}` });
    else seen.set(name, { path: name, mode: FILE_MODES[path], type: 'blob', sha: blobSha(path) });
  }
  return [...seen.values()];
}

function fakeGitData(token: string, repo: string, tail: string, init: RequestInit, readonly: boolean): Response {
  const method = init.method ?? 'GET';
  const body = method === 'GET' ? {} : (JSON.parse(String(init.body ?? '{}')) as Obj);
  const key = `${token}|${repo}`;
  const commit = /^commits\/([0-9a-f]+)$/.exec(tail);
  if (commit && method === 'GET') {
    return commit[1] === headShaOf(token, repo) ? json({ sha: commit[1], tree: { sha: 'tree.' } }) : json({ message: 'Not Found' }, 404);
  }
  const tree = /^trees\/tree\.([0-9a-f]*)$/.exec(tail);
  if (tree && method === 'GET') return json({ sha: `tree.${tree[1]}`, tree: treeEntries(Buffer.from(tree[1], 'hex').toString('utf8')), truncated: false });
  if (readonly && method !== 'GET') return json({ message: 'Resource not accessible by personal access token' }, 403);
  if (tail === 'trees' && method === 'POST') {
    const entries = Array.isArray(body.tree) ? (body.tree as Obj[]) : [];
    if (body.base_tree !== 'tree.' || !entries.length) return json({ message: 'Invalid tree' }, 422);
    const files: Record<string, string> = {};
    for (const e of entries) {
      const path = String(e.path ?? '');
      if (e.type !== 'blob' || typeof e.content !== 'string' || FILE_MODES[path] !== e.mode) return json({ message: `Invalid tree entry ${path}` }, 422);
      files[path] = e.content;
    }
    const sha = `ptree${++pendingSeq}`;
    pendingTrees.set(`${key}|${sha}`, files);
    return json({ sha }, 201);
  }
  if (tail === 'commits' && method === 'POST') {
    const files = pendingTrees.get(`${key}|${String(body.tree)}`);
    const parents = Array.isArray(body.parents) ? body.parents : [];
    if (!files || parents.length !== 1 || typeof body.message !== 'string' || !body.message) return json({ message: 'Invalid commit' }, 422);
    const sha = `${String(++pendingSeq).padStart(6, '0')}${SHA.slice(6)}`;
    pendingCommits.set(`${key}|${sha}`, { parent: String(parents[0]), files, message: body.message });
    return json({ sha, tree: { sha: body.tree } }, 201);
  }
  const ref = /^refs\/heads\/(.+)$/.exec(tail);
  if (ref && method === 'PATCH') {
    const c = pendingCommits.get(`${key}|${String(body.sha)}`);
    if (!c) return json({ message: 'Object does not exist' }, 422);
    if (c.parent !== headShaOf(token, repo) || body.force) return json({ message: 'Update is not a fast forward' }, 422);
    for (const [path, text] of Object.entries(c.files)) branchFiles.set(`${key}|${path}`, text);
    pendingCommits.delete(`${key}|${String(body.sha)}`);
    return json({ ref: `refs/heads/${decodeURIComponent(ref[1])}`, object: { sha: moveHead(token, repo, String(body.sha)), type: 'commit' } });
  }
  return json({ message: 'Not Found' }, 404);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-ratelimit-remaining': '4999' } });
}

function at(min: number): string {
  return new Date(Date.now() - min * 60_000).toISOString();
}

/** Una lista REST cortada en páginas como GitHub, con el header Link si hay más de una. */
function page(url: URL, items: Obj[]): Response {
  const per = Math.min(100, Math.max(1, Number(url.searchParams.get('per_page')) || 30));
  const n = Math.max(1, Number(url.searchParams.get('page')) || 1);
  const last = Math.max(1, Math.ceil(items.length / per));
  const res = json(items.slice((n - 1) * per, n * per));
  if (last > 1) {
    const href = (p: number) => {
      const u = new URL(url);
      u.searchParams.set('per_page', String(per));
      u.searchParams.set('page', String(p));
      return u.toString();
    };
    const rels = [...(n < last ? [`<${href(n + 1)}>; rel="next"`] : []), `<${href(last)}>; rel="last"`];
    res.headers.set('link', rels.join(', '));
  }
  return res;
}

/** Los comentarios de más de un PR con mucho movimiento ("busy" en el token): uno por hilo, en la línea 4. */
function busyComments(key: string): Obj[] {
  if (!key.includes('busy')) return [];
  return Array.from({ length: 150 }, (_, i) => ({
    id: 10000 + i,
    user: { login: 'hubot' },
    path: 'src/auth/redirect.ts',
    line: 4,
    side: 'RIGHT',
    body: `Note ${i + 1}`,
    created_at: at(200 - i),
  }));
}

function commentsOf(key: string): Obj[] {
  return [
    ...busyComments(key),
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
  const first = Math.min(100, Math.max(1, Number(variables.first) || 100));
  const from = typeof variables.after === 'string' ? Number(variables.after.replace(/^c/, '')) || 0 : 0;
  const nodes = roots.slice(from, from + first).map((id) => threadNode(token, !readonly, id));
  const hasNextPage = from + first < roots.length;
  const pageInfo = { hasNextPage, endCursor: hasNextPage ? `c${from + first}` : null };
  return json({ data: { repository: { pullRequest: { reviewThreads: { pageInfo, nodes } } } } });
}

/**
 * Los PRs que piden review al dueño del token (GET /search/issues?q=…review-requested:@me): acme/e2e#7 (el que los
 * e2e vinculan a un issue) y acme/web#42, un borrador sin issue. Como en GitHub, una review enviada con ese token o un
 * merge sacan al PR de la lista; un token con "noreviews" no tiene pedidos.
 */
const REVIEW_REQUESTS = [
  { repo: 'acme/e2e', number: 7, title: 'Fix login redirect loop', author: 'octocat', draft: false, minutes: 40 },
  { repo: 'acme/web', number: 42, title: 'Rate limit the CSV export endpoint', author: 'hubot', draft: true, minutes: 90 },
];

function fakeReviewRequests(token: string, q: string): Response {
  if (!/review-requested:@me/.test(q) || !/is:pr/.test(q)) return json({ total_count: 0, incomplete_results: false, items: [] });
  const open = token.includes('noreviews')
    ? []
    : REVIEW_REQUESTS.filter((pr) => {
        const key = `${token}|${pr.repo}#${pr.number}`;
        return !mergedPrs.has(key) && !(submitted.get(key) ?? []).length;
      });
  return json({
    total_count: open.length,
    incomplete_results: false,
    items: open.map((pr) => ({
      number: pr.number,
      title: pr.title,
      html_url: `https://github.com/${pr.repo}/pull/${pr.number}`,
      repository_url: `https://api.github.com/repos/${pr.repo}`,
      state: 'open',
      draft: pr.draft,
      user: { login: pr.author },
      updated_at: at(pr.minutes),
      pull_request: { url: `https://api.github.com/repos/${pr.repo}/pulls/${pr.number}` },
    })),
  });
}

export async function fakePrResponse(url: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = (headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (token === 'fake-bad') return json({ message: 'Bad credentials' }, 401);
  const readonly = token.includes('readonly');
  const viewer = token.includes('org') ? 'acme-bot' : 'octo-fake';
  const u = new URL(url);
  if (u.hostname === 'api.github.com' && u.pathname === '/search/issues') return fakeReviewRequests(token, u.searchParams.get('q') ?? '');
  if (u.hostname === 'api.github.com' && u.pathname === '/graphql' && init.method === 'POST') return fakeGraphql(token, init, readonly);
  const git = /^\/repos\/([^/]+)\/([^/]+)\/git\/(.+)$/.exec(u.pathname);
  if (u.hostname === 'api.github.com' && git) return fakeGitData(token, `${git[1]}/${git[2]}`, git[3], init, readonly);
  const contents = /^\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/.exec(u.pathname);
  if (u.hostname === 'api.github.com' && contents) {
    return fakeContents(token, `${contents[1]}/${contents[2]}`, decodeURIComponent(contents[3]), init, readonly);
  }
  const squashOnly = token.includes('squashonly');
  const repoOnly = /^\/repos\/([^/]+)\/([^/]+)$/.exec(u.pathname);
  if (u.hostname === 'api.github.com' && repoOnly) {
    return json({ full_name: `${repoOnly[1]}/${repoOnly[2]}`, allow_merge_commit: !squashOnly, allow_squash_merge: true, allow_rebase_merge: !squashOnly });
  }
  const mm = /^\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)\/merge$/.exec(u.pathname);
  if (u.hostname === 'api.github.com' && mm && init.method === 'PUT') {
    if (readonly) return json({ message: 'Resource not accessible by personal access token' }, 403);
    const key = `${token}|${mm[1]}/${mm[2]}#${mm[3]}`;
    if (mergedPrs.has(key)) return json({ message: 'Pull Request is not mergeable' }, 405);
    if (token.includes('conflict')) return json({ message: 'Pull Request is not mergeable' }, 405);
    const body = JSON.parse(String(init.body ?? '{}')) as { merge_method?: string; sha?: string };
    const method = body.merge_method ?? 'merge';
    if (squashOnly && method !== 'squash') return json({ message: 'Merge commits are not allowed on this repository.' }, 405);
    if (body.sha && body.sha !== headShaOf(token, `${mm[1]}/${mm[2]}`)) return json({ message: 'Head branch was modified. Review and try the merge again.' }, 409);
    mergedPrs.set(key, method);
    return json({ sha: 'e5bd3914e2e596debea16f433f57875b5b90bcd6', merged: true, message: 'Pull Request successfully merged' });
  }
  const m = /^\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)(\/reviews|\/comments|\/comments\/(\d+)\/replies)?$/.exec(u.pathname);
  if (u.hostname !== 'api.github.com' || !m) return json({ message: 'Not Found' }, 404);
  const [, owner, name, num, tail, replyTo] = m;
  const repo = `${owner}/${name}`;
  const key = `${token}|${repo}#${num}`;
  if (!tail) {
    if ((headers.get('accept') ?? '').includes('diff')) return new Response(DIFF, { status: 200, headers: { 'content-type': 'text/plain' } });
    const listed = REVIEW_REQUESTS.find((pr) => pr.repo === repo && pr.number === Number(num));
    return json({
      number: Number(num),
      title: listed?.title ?? 'Fix login redirect loop',
      html_url: `https://github.com/${repo}/pull/${num}`,
      state: mergedPrs.has(key) ? 'closed' : 'open',
      draft: listed?.draft ?? false,
      merged: mergedPrs.has(key),
      mergeable: !token.includes('conflict'),
      mergeable_state: token.includes('conflict') ? 'dirty' : 'clean',
      user: { login: listed?.author ?? 'octocat' },
      head: { sha: headShaOf(token, repo), ref: 'octocat/fix-login', repo: { full_name: repo } },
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
    const busy = key.includes('busy')
      ? Array.from({ length: 120 }, (_, i) => ({ id: 20000 + i, user: { login: 'hubot' }, state: 'COMMENTED', body: `Pass ${i + 1}`, submitted_at: at(400 - i) }))
      : [];
    return page(u, [...busy, { id: 1, user: { login: 'hubot' }, state: 'COMMENTED', body: 'Looks close. One question on the redirect.', submitted_at: at(30) }, ...(submitted.get(key) ?? [])]);
  }
  return page(u, commentsOf(key));
}
