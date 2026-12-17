/**
 * Track › revisar un pull request vinculado desde el issue (como Diffs de Linear): el diff archivo por archivo, las
 * reviews y los comentarios en líneas que ya tiene, y enviar una review (aprobar, pedir cambios o comentar, con
 * comentarios en líneas) como la propia persona en GitHub.
 *
 * El token es el de la cuenta de GitHub que la persona conectó en Fleet (el mismo que usa Crew): Track nunca revisa
 * con un token del workspace, así la review queda a nombre de quien la escribe. Para leer alcanza el token de solo
 * lectura que pide Fleet (Pull requests y Contents); para enviar hace falta Pull requests con escritura.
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
import {
  RESOLVE_MUTATION,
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
  type DraftComment,
  type PrReviewComment,
  type PrReviewData,
  type PrMergeMethod,
  type PrReviewEvent,
  type PrThreadState,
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

async function threadsOf(token: string, link: TrackIssueLink): Promise<Record<string, PrThreadState>> {
  const [owner, name] = link.repo.split('/');
  return parseReviewThreads(await graphql(token, THREADS_QUERY, { owner, name, number: Number(link.ref) }, false));
}

/** El PR para revisar: cabecera, diff (cortado si es enorme), reviews, comentarios en líneas y el estado de los hilos. */
export async function loadPrReview(ws: string, person: string, link: TrackIssueLink): Promise<PrReviewData> {
  const conn = await connectionFor(ws, person, link.repo);
  const base = `/repos/${link.repo}/pulls/${link.ref}`;
  const [metaRaw, diffRes, reviewsRaw, commentsRaw, threads, repoRaw] = await Promise.all([
    ghJson(conn.token, base),
    gh(conn.token, base, { accept: 'application/vnd.github.diff' }),
    ghJson(conn.token, `${base}/reviews?per_page=100`),
    ghJson(conn.token, `${base}/comments?per_page=100`),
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
