/**
 * Track › revisar un pull request vinculado desde el issue (como Diffs de Linear): el diff archivo por archivo, las
 * reviews y los comentarios en líneas que ya tiene, y enviar una review (aprobar, pedir cambios o comentar, con
 * comentarios en líneas) como la propia persona en GitHub.
 *
 * El token es el de la cuenta de GitHub que la persona conectó en Fleet (el mismo que usa Crew): Track nunca revisa
 * con un token del workspace, así la review queda a nombre de quien la escribe. Para leer alcanza el token de solo
 * lectura que pide Fleet (Pull requests y Contents); para enviar hace falta Pull requests con escritura.
 *
 * Aplicar un cambio sugerido: un commit en la rama del PR con el archivo cambiado (API de contenidos), como "Commit
 * suggestion" en GitHub; hace falta Contents con escritura en el repo de la rama. Después resuelve el hilo. Una tanda
 * de sugerencias (de uno o varios archivos) va en un solo commit con la API de datos de git (árbol, commit y mover la
 * rama sin forzar), con el modo de cada archivo como estaba.
 *
 * Mergear: con el mismo token (hace falta Contents con escritura en el repo). El issue no se mueve desde acá: lo
 * mueve el webhook de GitHub cuando llega el merge, con las reglas del proyecto, igual que un merge hecho en GitHub.
 *
 * Permisos: hace falta ver el issue en Track (issueAccess en la ruta) y que el vínculo sea un PR de ese issue.
 * FLEET_FAKE=1 y un token "fake…": lib/track-pr-review-fake.ts, sin red (e2e y modo offline). Server-only.
 */
import { getDb } from './db';
import { open } from './secret-box';
import { fleetFake } from './fleet/http';
import { isRepoName } from './fleet/github';
import { setReview, type TrackIssueLink } from './track-github';
import { allIssuesWhere } from './track-data';
import {
  MAX_PR_PAGES,
  MAX_REVIEW_REQUESTS,
  RESOLVE_MUTATION,
  lastPageOf,
  nextThreadsCursor,
  REVIEW_REQUESTS_QUERY,
  parseReviewRequests,
  applySuggestionEdits,
  applySuggestionText,
  batchCommitMessage,
  blobModeOf,
  groupSuggestionEdits,
  THREADS_QUERY,
  UNRESOLVE_MUTATION,
  clipPatch,
  graphqlErrorOf,
  linkStateOf,
  mergeBlockOf,
  mergeMethodsOf,
  parsePrMeta,
  parseReviewComments,
  parseReviewThreads,
  parseReviews,
  parseThreadMutation,
  pickConnection,
  reviewPayload,
  suggestionOf,
  type DraftComment,
  type PrReviewComment,
  type PrReviewData,
  type PrReviewRequest,
  type PrMergeMethod,
  type PrReviewEvent,
  type PrThreadState,
  type SuggestionEdit,
} from './track-pr-review-core';

const API = 'https://api.github.com';

export class PrReviewError extends Error {
  constructor(
    public code: string,
    public status: number,
  ) {
    super(code);
  }
}

interface Conn {
  account: string;
  token: string;
  repos: string[];
}

function reposOf(config: string): string[] {
  try {
    const cfg = JSON.parse(config || '{}') as { repos?: unknown };
    return Array.isArray(cfg.repos) ? cfg.repos.filter(isRepoName) : [];
  } catch {
    return [];
  }
}

/** La cuenta de GitHub de la persona en Fleet para este repo (ver pickConnection). */
async function connectionFor(ws: string, person: string, repo: string): Promise<Conn> {
  const rows = (await getDb()
    .prepare("SELECT account, token, config FROM fleet_connections WHERE workspace_id = ? AND person_id = ? AND kind = 'github' ORDER BY created_at")
    .all(ws, person)) as Array<{ account: string; token: string; config: string }>;
  const conn = pickConnection(
    rows.map((r) => ({ account: r.account, token: r.token, repos: reposOf(r.config) })),
    repo,
  );
  if (!conn) throw new PrReviewError('github_not_connected', 409);
  const token = open(conn.token);
  if (!token) throw new PrReviewError('github_unauthorized', 400);
  return { ...conn, token };
}

/**
 * Un PR suelto (de la cola de Reviews, sin issue) con la forma de un vínculo, para revisarlo con las mismas funciones.
 * Sin issue_id: setReview no encuentra vínculo y no toca nada (el estado lo trae el webhook a los issues que lo tengan).
 */
export function looseLink(repo: string, number: number): TrackIssueLink {
  if (!isRepoName(repo) || !Number.isInteger(number) || number < 1) throw new PrReviewError('not_found', 404);
  const now = new Date().toISOString();
  return {
    id: `${repo}#${number}`,
    issue_id: '',
    kind: 'pr',
    repo,
    ref: String(number),
    url: `https://github.com/${repo}/pull/${number}`,
    title: '',
    state: 'open',
    branch: null,
    author: null,
    created_at: now,
    updated_at: now,
  };
}

/**
 * La cola de Reviews (como la de Linear): los PRs abiertos que le piden review a la persona en GitHub, con cada
 * cuenta que conectó en Fleet en este workspace (búsqueda review-requested:@me con su token: los pedidos a un equipo
 * suyo también cuentan). Quedan afuera los que ya salen arriba como issue (vinculados a un issue visible con el pedido
 * registrado para esa cuenta); los vinculados a un issue sin el pedido registrado salen con el issue al lado.
 * Si una cuenta falla y otra no, se ven los de la que anduvo; si fallan todas, el error de la primera.
 */
export async function listReviewRequests(
  teamId: string | null,
  ws: string,
  person: string,
): Promise<{ connected: boolean; rows: PrReviewRequest[]; error: string | null }> {
  const conns = (await getDb()
    .prepare("SELECT account, token FROM fleet_connections WHERE workspace_id = ? AND person_id = ? AND kind = 'github' ORDER BY created_at")
    .all(ws, person)) as Array<{ account: string; token: string }>;
  if (!conns.length) return { connected: false, rows: [], error: null };
  const byAccount = new Map<string, string>();
  for (const c of conns) {
    const key = (c.account || c.token).toLowerCase();
    if (!byAccount.has(key)) byAccount.set(key, c.token);
  }
  const q = encodeURIComponent(REVIEW_REQUESTS_QUERY);
  const results = await Promise.all(
    [...byAccount.values()].map(async (sealed) => {
      const token = open(sealed);
      if (!token) return { rows: [] as PrReviewRequest[], error: 'github_unauthorized' };
      try {
        return { rows: parseReviewRequests(await ghJson(token, `/search/issues?q=${q}&sort=updated&order=desc&per_page=${MAX_REVIEW_REQUESTS}`)), error: null };
      } catch (err) {
        return { rows: [] as PrReviewRequest[], error: err instanceof PrReviewError ? err.code : 'github_error' };
      }
    }),
  );
  const seen = new Set<string>();
  const found: PrReviewRequest[] = [];
  for (const r of results) {
    for (const pr of r.rows) {
      const key = `${pr.repo.toLowerCase()}#${pr.number}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(pr);
    }
  }
  const failed = results.find((r) => r.error);
  if (!found.length && failed && results.every((r) => r.error)) return { connected: true, rows: [], error: failed.error };
  if (!found.length) return { connected: true, rows: [], error: null };

  // Los vínculos de esos PRs en issues que la persona ve en este workspace.
  const { whereSql, args } = await allIssuesWhere(teamId, ws);
  const keys = found.map((pr) => `${pr.repo.toLowerCase()}#${pr.number}`);
  const links = (await getDb()
    .prepare(
      `SELECT lower(l.repo) || '#' || l.ref AS k, l.state, l.reviews, i.id, i.identifier FROM track_issue_links l
       JOIN track_issues_live i ON i.id = l.issue_id
       WHERE l.kind = 'pr' AND lower(l.repo) || '#' || l.ref IN (${keys.map(() => '?').join(', ')}) AND ${whereSql}
       ORDER BY l.created_at`,
    )
    .all(...keys, ...args)) as Array<{ k: string; state: string; reviews: string | null; id: string; identifier: string }>;
  const logins = new Set(conns.map((c) => c.account.toLowerCase()).filter(Boolean));
  const listed = new Set<string>();
  const issueOf = new Map<string, { id: string; identifier: string }>();
  for (const l of links) {
    let reviews: Record<string, unknown> = {};
    try {
      reviews = JSON.parse(l.reviews || '{}') as Record<string, unknown>;
    } catch {
      reviews = {};
    }
    const requested = Object.entries(reviews).some(([login, st]) => st === 'requested' && logins.has(login.toLowerCase()));
    if (requested && (l.state === 'open' || l.state === 'draft')) listed.add(l.k);
    if (!issueOf.has(l.k)) issueOf.set(l.k, { id: l.id, identifier: l.identifier });
  }
  const rows = found
    .filter((pr) => !listed.has(`${pr.repo.toLowerCase()}#${pr.number}`))
    .map((pr) => ({ ...pr, issue: issueOf.get(`${pr.repo.toLowerCase()}#${pr.number}`) ?? null }));
  return { connected: true, rows, error: null };
}

/** El PR vinculado al issue, o 404 (otro issue, un commit, o un repo con forma rara). */
export async function prLinkOf(issueId: string, linkId: string): Promise<TrackIssueLink> {
  const link = (await getDb()
    .prepare("SELECT * FROM track_issue_links WHERE id = ? AND issue_id = ? AND kind = 'pr'")
    .get(linkId, issueId)) as TrackIssueLink | undefined;
  if (!link || !isRepoName(link.repo) || !/^\d{1,9}$/.test(link.ref)) throw new PrReviewError('not_found', 404);
  return link;
}

async function gh(token: string, path: string, init: { method?: string; body?: unknown; accept?: string } = {}): Promise<Response> {
  const req: RequestInit = {
    method: init.method ?? 'GET',
    headers: {
      authorization: `Bearer ${token}`,
      accept: init.accept ?? 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'zerosoft-track',
      'content-type': 'application/json',
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  };
  if (fleetFake() && token.startsWith('fake')) {
    const { fakePrResponse } = await import('./track-pr-review-fake');
    return fakePrResponse(`${API}${path}`, req);
  }
  return fetch(`${API}${path}`, { ...req, signal: AbortSignal.timeout(20_000), cache: 'no-store' });
}

/** Respuesta de GitHub con error → código de Track. */
async function failOf(res: Response, writing: boolean): Promise<PrReviewError> {
  if (res.status === 401) return new PrReviewError('github_unauthorized', 400);
  if (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0')) {
    return new PrReviewError('github_rate_limited', 429);
  }
  if (res.status === 403) return new PrReviewError(writing ? 'github_no_write' : 'pr_not_found', writing ? 403 : 404);
  // Sin acceso al repo GitHub contesta 404 (no dice si existe).
  if (res.status === 404) return new PrReviewError(writing ? 'github_no_write' : 'pr_not_found', writing ? 403 : 404);
  if (res.status === 422) {
    const body = (await res.json().catch(() => ({}))) as { message?: string; errors?: unknown[] };
    const text = `${body.message ?? ''} ${JSON.stringify(body.errors ?? [])}`;
    if (/own pull request/i.test(text)) return new PrReviewError('own_pull_request', 422);
    if (/line|position|diff/i.test(text)) return new PrReviewError('comment_outside_diff', 422);
    return new PrReviewError('github_rejected', 422);
  }
  return new PrReviewError('github_error', 502);
}

async function ghJson(token: string, path: string): Promise<unknown> {
  const res = await gh(token, path);
  if (!res.ok) throw await failOf(res, false);
  return res.json();
}

/** GraphQL de GitHub con el token de la persona; los errores (que llegan con 200) se vuelven PrReviewError. */
async function graphql(token: string, query: string, variables: Record<string, unknown>, writing: boolean): Promise<unknown> {
  const res = await gh(token, '/graphql', { method: 'POST', body: { query, variables } });
  if (!res.ok) throw await failOf(res, writing);
  const body = await res.json().catch(() => ({}));
  const code = graphqlErrorOf(body);
  if (code) throw new PrReviewError(code, code === 'github_no_write' ? 403 : code === 'pr_not_found' ? 404 : code === 'github_rate_limited' ? 429 : 502);
  return body;
}

/**
 * Una lista REST del PR entera (comentarios o reviews): GitHub da como mucho 100 por página, y en un PR con más lo
 * nuevo queda en las últimas. La primera página dice cuántas hay (Link rel="last") y el resto se piden juntas, hasta
 * MAX_PR_PAGES. Del Link solo se toma el número: los pedidos van siempre a `path`.
 */
async function ghList(token: string, path: string): Promise<unknown[]> {
  const res = await gh(token, `${path}?per_page=100`);
  if (!res.ok) throw await failOf(res, false);
  const first: unknown = await res.json();
  if (!Array.isArray(first)) return [];
  const last = Math.min(lastPageOf(res.headers.get('link')), MAX_PR_PAGES);
  const rest = await Promise.all(Array.from({ length: Math.max(0, last - 1) }, (_, i) => ghJson(token, `${path}?per_page=100&page=${i + 2}`)));
  return first.concat(...rest.map((p) => (Array.isArray(p) ? p : [])));
}

/** Los hilos del PR con su estado, página por página (de a 100, hasta MAX_PR_PAGES). */
async function threadsOf(token: string, link: TrackIssueLink): Promise<Record<string, PrThreadState>> {
  const [owner, name] = link.repo.split('/');
  const out: Record<string, PrThreadState> = {};
  let after: string | null = null;
  for (let i = 0; i < MAX_PR_PAGES; i++) {
    const body = await graphql(token, THREADS_QUERY, { owner, name, number: Number(link.ref), after }, false);
    Object.assign(out, parseReviewThreads(body));
    after = nextThreadsCursor(body);
    if (!after) break;
  }
  return out;
}

/** El PR para revisar: cabecera, diff (cortado si es enorme), reviews, comentarios en líneas y el estado de los hilos. */
export async function loadPrReview(ws: string, person: string, link: TrackIssueLink): Promise<PrReviewData> {
  const conn = await connectionFor(ws, person, link.repo);
  const base = `/repos/${link.repo}/pulls/${link.ref}`;
  const [metaRaw, diffRes, reviewsRaw, commentsRaw, threads, repoRaw] = await Promise.all([
    ghJson(conn.token, base),
    gh(conn.token, base, { accept: 'application/vnd.github.diff' }),
    ghList(conn.token, `${base}/reviews`),
    ghList(conn.token, `${base}/comments`),
    // Sin el estado de los hilos la revisión igual sirve: se ven todos abiertos y sin botón de resolver.
    threadsOf(conn.token, link).catch(() => ({}) as Record<string, PrThreadState>),
    // Las formas de mergear del repo; sin ellas se ofrecen las tres y GitHub dice que no si alguna no va.
    ghJson(conn.token, `/repos/${link.repo}`).catch(() => null),
  ]);
  const pr = parsePrMeta(link.repo, metaRaw);
  if (!pr) throw new PrReviewError('pr_not_found', 404);
  // Un diff demasiado grande para la API (406) no impide ver la cabecera ni las reviews.
  let patch = '';
  let truncated = false;
  if (diffRes.ok) ({ patch, truncated } = clipPatch(await diffRes.text()));
  else if (diffRes.status === 406 || diffRes.status === 422) truncated = true;
  else throw await failOf(diffRes, false);
  return {
    pr,
    patch,
    truncated,
    reviews: parseReviews(reviewsRaw),
    comments: parseReviewComments(commentsRaw),
    threads,
    viewer: conn.account,
    mergeMethods: mergeMethodsOf(repoRaw),
  };
}

/**
 * Mergea el PR como la persona, con la forma elegida y solo si la cabeza sigue siendo la que vio (sha): si alguien
 * empujó algo mientras tanto, GitHub responde 409 y no se mergea nada que no se revisó.
 */
export async function mergePr(
  ws: string,
  person: string,
  link: TrackIssueLink,
  input: { method: PrMergeMethod; sha: string },
): Promise<{ merged: true; sha: string }> {
  const conn = await connectionFor(ws, person, link.repo);
  const pr = parsePrMeta(link.repo, await ghJson(conn.token, `/repos/${link.repo}/pulls/${link.ref}`));
  if (!pr) throw new PrReviewError('pr_not_found', 404);
  const block = mergeBlockOf(pr);
  if (block) throw new PrReviewError(block === 'conflicts' ? 'merge_conflicts' : block === 'draft' ? 'merge_draft' : 'merge_closed', 409);
  if (pr.headSha && input.sha && pr.headSha !== input.sha) throw new PrReviewError('merge_head_changed', 409);
  const res = await gh(conn.token, `/repos/${link.repo}/pulls/${link.ref}/merge`, {
    method: 'PUT',
    body: { merge_method: input.method, ...(input.sha ? { sha: input.sha } : {}) },
  });
  if (!res.ok) throw await mergeFailOf(res);
  const body = (await res.json().catch(() => ({}))) as { sha?: unknown; merged?: unknown };
  if (body.merged === false) throw new PrReviewError('merge_not_mergeable', 409);
  return { merged: true, sha: typeof body.sha === 'string' ? body.sha.slice(0, 64) : '' };
}

/** Errores del merge: 405 no se puede (o la forma no está permitida), 409 la cabeza cambió, 403/404 sin permiso. */
async function mergeFailOf(res: Response): Promise<PrReviewError> {
  if (res.status === 405) {
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    if (/not allowed/i.test(body.message ?? '')) return new PrReviewError('merge_method_not_allowed', 409);
    return new PrReviewError('merge_not_mergeable', 409);
  }
  if (res.status === 409) return new PrReviewError('merge_head_changed', 409);
  if (res.status === 403 || res.status === 404) {
    if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0') return new PrReviewError('github_rate_limited', 429);
    return new PrReviewError('github_no_merge', 403);
  }
  return failOf(res, true);
}

/** Envía la review como la persona y deja su estado en el vínculo del issue (la insignia cambia sin esperar el webhook). */
export async function submitPrReview(
  ws: string,
  person: string,
  link: TrackIssueLink,
  input: { event: PrReviewEvent; body: string; comments: DraftComment[]; commitId: string },
): Promise<{ state: 'approved' | 'changes_requested' | 'commented'; login: string }> {
  const built = reviewPayload(input);
  if (!built.ok) throw new PrReviewError(built.error, 400);
  const conn = await connectionFor(ws, person, link.repo);
  const res = await gh(conn.token, `/repos/${link.repo}/pulls/${link.ref}/reviews`, { method: 'POST', body: built.payload });
  if (!res.ok) throw await failOf(res, true);
  const body = (await res.json().catch(() => ({}))) as { user?: { login?: string } };
  const login = (body.user?.login || conn.account || '').slice(0, 60);
  const state = linkStateOf(input.event);
  if (login) await setReview(link.issue_id, link.repo, link.ref, login, state);
  return { state, login };
}

/** Responde un hilo como la persona: sale enseguida, fuera de la review que esté escribiendo (como "Reply" en GitHub). */
export async function replyToThread(ws: string, person: string, link: TrackIssueLink, commentId: number, body: string): Promise<PrReviewComment> {
  const text = body.trim();
  if (!text) throw new PrReviewError('reply_body_required', 400);
  const conn = await connectionFor(ws, person, link.repo);
  const res = await gh(conn.token, `/repos/${link.repo}/pulls/${link.ref}/comments/${commentId}/replies`, { method: 'POST', body: { body: text } });
  if (!res.ok) throw await failOf(res, true);
  const [comment] = parseReviewComments([await res.json().catch(() => ({}))]);
  if (!comment) throw new PrReviewError('github_error', 502);
  return { ...comment, replyTo: comment.replyTo ?? commentId };
}

/**
 * Resuelve o reabre un hilo como la persona. El hilo tiene que ser de este PR (se busca entre los del PR antes de
 * tocarlo): con el id de un hilo de otro repo la ruta del issue no sirve de atajo.
 */
export async function setThreadResolved(ws: string, person: string, link: TrackIssueLink, threadId: string, resolved: boolean): Promise<PrThreadState> {
  const conn = await connectionFor(ws, person, link.repo);
  const threads = await threadsOf(conn.token, link);
  if (!Object.values(threads).some((t) => t.threadId === threadId)) throw new PrReviewError('thread_not_found', 404);
  const body = await graphql(conn.token, resolved ? RESOLVE_MUTATION : UNRESOLVE_MUTATION, { threadId }, true);
  const state = parseThreadMutation(body);
  if (!state) throw new PrReviewError('github_error', 502);
  return state;
}

/** Errores de la API de contenidos al aplicar: 409/422 el archivo cambió en la rama, 403/404 sin permiso de escritura. */
async function applyFailOf(res: Response): Promise<PrReviewError> {
  if (res.status === 409) return new PrReviewError('suggestion_head_changed', 409);
  if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0') return new PrReviewError('github_rate_limited', 429);
  if (res.status === 403 || res.status === 404) return new PrReviewError('github_no_write', 403);
  if (res.status === 422) return new PrReviewError('suggestion_head_changed', 409);
  return failOf(res, true);
}

/**
 * Aplica el cambio sugerido de un comentario como la persona: un commit en la rama del PR que reemplaza las líneas
 * comentadas por la sugerencia, y después resuelve el hilo (si no se puede, el commit igual quedó). Solo si el PR
 * sigue abierto, la cabeza es la que vio (sha) y el comentario es de este PR, del lado nuevo y no quedó viejo.
 */
export async function applySuggestion(
  ws: string,
  person: string,
  link: TrackIssueLink,
  input: { commentId: number; sha: string },
): Promise<{ applied: true; sha: string; thread: PrThreadState | null }> {
  const conn = await connectionFor(ws, person, link.repo);
  const base = `/repos/${link.repo}/pulls/${link.ref}`;
  const pr = parsePrMeta(link.repo, await ghJson(conn.token, base));
  if (!pr) throw new PrReviewError('pr_not_found', 404);
  if (pr.state !== 'open') throw new PrReviewError('merge_closed', 409);
  if (pr.headSha && input.sha && pr.headSha !== input.sha) throw new PrReviewError('suggestion_head_changed', 409);
  if (!isRepoName(pr.headRepo) || !pr.headRef) throw new PrReviewError('pr_not_found', 404);
  // El comentario se busca entre los del PR: un id de otro PR o repo no sirve de atajo.
  const comments = parseReviewComments(await ghList(conn.token, `${base}/comments`));
  const comment = comments.find((c) => c.id === input.commentId);
  if (!comment) throw new PrReviewError('thread_not_found', 404);
  const suggestion = suggestionOf(comment.body);
  if (suggestion === null || comment.side !== 'RIGHT') throw new PrReviewError('suggestion_invalid', 400);
  // Una respuesta comenta la línea de su hilo: GitHub la trae con la línea del primero.
  if (!comment.line) throw new PrReviewError('suggestion_outdated', 409);
  const path = comment.path.split('/').map(encodeURIComponent).join('/');
  const fileRes = await gh(conn.token, `/repos/${pr.headRepo}/contents/${path}?ref=${encodeURIComponent(pr.headRef)}`);
  if (!fileRes.ok) throw fileRes.status === 404 ? new PrReviewError('suggestion_outdated', 409) : await failOf(fileRes, false);
  const file = (await fileRes.json().catch(() => ({}))) as { content?: unknown; encoding?: unknown; sha?: unknown };
  // Más de 1 MB la API no trae el contenido: eso se aplica en GitHub.
  if (file.encoding !== 'base64' || typeof file.content !== 'string' || typeof file.sha !== 'string') {
    throw new PrReviewError('suggestion_file_too_large', 422);
  }
  const text = Buffer.from(file.content, 'base64').toString('utf8');
  const next = applySuggestionText(text, comment.startLine ?? comment.line, comment.line, suggestion);
  if (next === null) throw new PrReviewError('suggestion_outdated', 409);
  const res = await gh(conn.token, `/repos/${pr.headRepo}/contents/${path}`, {
    method: 'PUT',
    body: {
      message: `Apply suggestion from code review${comment.login ? ` by @${comment.login}` : ''}`,
      content: Buffer.from(next, 'utf8').toString('base64'),
      sha: file.sha,
      branch: pr.headRef,
    },
  });
  if (!res.ok) throw await applyFailOf(res);
  const body = (await res.json().catch(() => ({}))) as { commit?: { sha?: unknown } };
  const sha = typeof body.commit?.sha === 'string' ? body.commit.sha.slice(0, 64) : '';
  // Resolver el hilo es un extra: si el token no puede o GitHub falla, el commit ya quedó.
  let thread: PrThreadState | null = null;
  try {
    const root = comment.replyTo ?? comment.id;
    const state = (await threadsOf(conn.token, link))[String(root)];
    if (state && !state.resolved && state.canResolve) thread = parseThreadMutation(await graphql(conn.token, RESOLVE_MUTATION, { threadId: state.threadId }, true));
  } catch {
    thread = null;
  }
  return { applied: true, sha, thread };
}

/** El modo de git de cada archivo en el árbol del commit, bajando carpeta por carpeta (con lo ya leído a mano). */
async function modesOf(token: string, repo: string, rootTree: string, paths: string[]): Promise<Map<string, string>> {
  const trees = new Map<string, Promise<Array<{ path?: unknown; mode?: unknown; type?: unknown; sha?: unknown }>>>();
  const treeOf = (sha: string) => {
    let p = trees.get(sha);
    if (!p) {
      p = (async () => {
        const res = await gh(token, `/repos/${repo}/git/trees/${encodeURIComponent(sha)}`);
        if (!res.ok) throw await failOf(res, false);
        const body = (await res.json().catch(() => ({}))) as { tree?: unknown };
        return Array.isArray(body.tree) ? (body.tree as Array<{ path?: unknown; mode?: unknown; type?: unknown; sha?: unknown }>) : [];
      })();
      trees.set(sha, p);
    }
    return p;
  };
  const modes = new Map<string, string>();
  for (const path of paths) {
    const parts = path.split('/');
    let sha = rootTree;
    let mode: unknown = null;
    for (let i = 0; i < parts.length; i++) {
      const entry = (await treeOf(sha)).find((e) => e.path === parts[i]);
      if (!entry || typeof entry.sha !== 'string') throw new PrReviewError('suggestion_outdated', 409);
      if (i === parts.length - 1) mode = entry.mode;
      else if (entry.type !== 'tree') throw new PrReviewError('suggestion_outdated', 409);
      sha = entry.sha;
    }
    const blob = blobModeOf(mode);
    if (!blob) throw new PrReviewError('suggestion_invalid', 400);
    modes.set(path, blob);
  }
  return modes;
}

/**
 * Aplica una tanda de cambios sugeridos como la persona, en un solo commit sobre la rama del PR (como "Commit
 * suggestions" de GitHub): lee cada archivo en la cabeza que se revisó, aplica sus cambios de abajo hacia arriba, arma
 * el árbol con el modo que tenía cada archivo, crea el commit y mueve la rama sin forzar (si alguien empujó entre
 * medio, GitHub dice que no y no queda nada). Después resuelve los hilos (si no se puede, el commit igual quedó).
 */
export async function applySuggestionBatch(
  ws: string,
  person: string,
  link: TrackIssueLink,
  input: { commentIds: number[]; sha: string },
): Promise<{ applied: true; sha: string; commentIds: number[]; threads: Record<string, PrThreadState> }> {
  const ids = [...new Set(input.commentIds)];
  const conn = await connectionFor(ws, person, link.repo);
  const base = `/repos/${link.repo}/pulls/${link.ref}`;
  const pr = parsePrMeta(link.repo, await ghJson(conn.token, base));
  if (!pr) throw new PrReviewError('pr_not_found', 404);
  if (pr.state !== 'open') throw new PrReviewError('merge_closed', 409);
  if (!pr.headSha || (input.sha && pr.headSha !== input.sha)) throw new PrReviewError('suggestion_head_changed', 409);
  if (!isRepoName(pr.headRepo) || !pr.headRef) throw new PrReviewError('pr_not_found', 404);
  const comments = parseReviewComments(await ghList(conn.token, `${base}/comments`));
  const picked: PrReviewComment[] = [];
  const edits: SuggestionEdit[] = [];
  for (const id of ids) {
    const comment = comments.find((c) => c.id === id);
    if (!comment) throw new PrReviewError('thread_not_found', 404);
    const suggestion = suggestionOf(comment.body);
    if (suggestion === null || comment.side !== 'RIGHT') throw new PrReviewError('suggestion_invalid', 400);
    if (!comment.line) throw new PrReviewError('suggestion_outdated', 409);
    picked.push(comment);
    edits.push({ path: comment.path, start: comment.startLine ?? comment.line, end: comment.line, text: suggestion });
  }
  const groups = groupSuggestionEdits(edits);
  if (!groups) throw new PrReviewError('suggestion_overlap', 400);
  const repo = pr.headRepo;
  const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');
  // Cada archivo como está en la cabeza revisada, con sus cambios aplicados.
  const changed = await Promise.all(
    [...groups].map(async ([path, list]) => {
      const res = await gh(conn.token, `/repos/${repo}/contents/${enc(path)}?ref=${encodeURIComponent(pr.headSha)}`);
      if (!res.ok) throw res.status === 404 ? new PrReviewError('suggestion_outdated', 409) : await failOf(res, false);
      const file = (await res.json().catch(() => ({}))) as { content?: unknown; encoding?: unknown };
      if (file.encoding !== 'base64' || typeof file.content !== 'string') throw new PrReviewError('suggestion_file_too_large', 422);
      const next = applySuggestionEdits(Buffer.from(file.content, 'base64').toString('utf8'), list);
      if (next === null) throw new PrReviewError('suggestion_outdated', 409);
      return { path, content: next };
    }),
  );
  const commitRes = await gh(conn.token, `/repos/${repo}/git/commits/${pr.headSha}`);
  if (!commitRes.ok) throw await failOf(commitRes, false);
  const rootTree = ((await commitRes.json().catch(() => ({}))) as { tree?: { sha?: unknown } }).tree?.sha;
  if (typeof rootTree !== 'string' || !rootTree) throw new PrReviewError('github_error', 502);
  const modes = await modesOf(conn.token, repo, rootTree, changed.map((c) => c.path));
  const treeRes = await gh(conn.token, `/repos/${repo}/git/trees`, {
    method: 'POST',
    body: { base_tree: rootTree, tree: changed.map((c) => ({ path: c.path, mode: modes.get(c.path), type: 'blob', content: c.content })) },
  });
  if (!treeRes.ok) throw await applyFailOf(treeRes);
  const tree = ((await treeRes.json().catch(() => ({}))) as { sha?: unknown }).sha;
  if (typeof tree !== 'string' || !tree) throw new PrReviewError('github_error', 502);
  const newRes = await gh(conn.token, `/repos/${repo}/git/commits`, {
    method: 'POST',
    body: { message: batchCommitMessage(picked.length, picked.map((c) => c.login)), tree, parents: [pr.headSha] },
  });
  if (!newRes.ok) throw await applyFailOf(newRes);
  const sha = ((await newRes.json().catch(() => ({}))) as { sha?: unknown }).sha;
  if (typeof sha !== 'string' || !sha) throw new PrReviewError('github_error', 502);
  // Sin forzar: si la rama se movió desde la cabeza revisada, GitHub responde 422 y el commit queda suelto.
  const refRes = await gh(conn.token, `/repos/${repo}/git/refs/heads/${enc(pr.headRef)}`, { method: 'PATCH', body: { sha, force: false } });
  if (!refRes.ok) throw await applyFailOf(refRes);
  const threads: Record<string, PrThreadState> = {};
  try {
    const states = await threadsOf(conn.token, link);
    for (const root of new Set(picked.map((c) => c.replyTo ?? c.id))) {
      const state = states[String(root)];
      if (!state || state.resolved || !state.canResolve) continue;
      const done = parseThreadMutation(await graphql(conn.token, RESOLVE_MUTATION, { threadId: state.threadId }, true));
      if (done) threads[String(root)] = done;
    }
  } catch {
    // Resolver es un extra: el commit ya quedó.
  }
  return { applied: true, sha: sha.slice(0, 64), commentIds: picked.map((c) => c.id), threads };
}
