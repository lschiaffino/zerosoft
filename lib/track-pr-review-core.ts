/**
 * Track › revisión de un pull request desde el issue (como Diffs de Linear): lo puro, sin red ni base. Lo usan el
 * servidor (lib/track-pr-review.ts) y el cliente (components/track/IssuePrReview.tsx). Los parsers reciben las
 * respuestas tal cual las da la API REST de GitHub.
 */

export type PrReviewEvent = 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT';
export type PrReviewState = 'approved' | 'changes_requested' | 'commented' | 'dismissed';
export type DiffSide = 'LEFT' | 'RIGHT';

export interface PrMeta {
  repo: string;
  number: number;
  title: string;
  url: string;
  state: 'open' | 'closed' | 'merged';
  draft: boolean;
  author: string;
  headSha: string;
  baseRef: string;
  headRef: string;
  additions: number;
  deletions: number;
  changedFiles: number;
}

export interface PrReview {
  id: number;
  login: string;
  state: PrReviewState;
  body: string;
  at: string | null;
}

export interface PrReviewComment {
  id: number;
  login: string;
  path: string;
  line: number;
  side: DiffSide;
  body: string;
  at: string | null;
}

export interface PrReviewData {
  pr: PrMeta;
  patch: string;
  truncated: boolean;
  reviews: PrReview[];
  comments: PrReviewComment[];
  /** La cuenta de GitHub con la que la persona revisa (la de Fleet). */
  viewer: string;
}

export interface DraftComment {
  path: string;
  line: number;
  side: DiffSide;
  body: string;
}

/** Diffs más largos se cortan en el último archivo entero: el resto se ve en GitHub. */
export const MAX_PATCH_CHARS = 600_000;
export const MAX_DRAFT_COMMENTS = 50;
export const MAX_COMMENT_CHARS = 10_000;

type Obj = Record<string, unknown>;

function obj(v: unknown): Obj {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
}
function str(v: unknown, max = 500): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}
function int(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : 0;
}
function iso(v: unknown): string | null {
  if (typeof v !== 'string' || !v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** GET /repos/{o}/{r}/pulls/{n} → lo que muestra la cabecera de la revisión. */
export function parsePrMeta(repo: string, body: unknown): PrMeta | null {
  const b = obj(body);
  const number = int(b.number);
  if (!number) return null;
  const merged = b.merged === true || Boolean(b.merged_at);
  return {
    repo,
    number,
    title: str(b.title, 300),
    url: str(b.html_url, 500),
    state: merged ? 'merged' : b.state === 'closed' ? 'closed' : 'open',
    draft: b.draft === true,
    author: str(obj(b.user).login, 60),
    headSha: str(obj(b.head).sha, 64),
    headRef: str(obj(b.head).ref, 255),
    baseRef: str(obj(b.base).ref, 255),
    additions: int(b.additions),
    deletions: int(b.deletions),
    changedFiles: int(b.changed_files),
  };
}

/** Estado de una review de GitHub (APPROVED…) al de Track; PENDING (borrador de otra persona) queda afuera. */
export function reviewStateOf(raw: unknown): PrReviewState | null {
  switch (String(raw ?? '').toUpperCase()) {
    case 'APPROVED':
      return 'approved';
    case 'CHANGES_REQUESTED':
      return 'changes_requested';
    case 'COMMENTED':
      return 'commented';
    case 'DISMISSED':
      return 'dismissed';
    default:
      return null;
  }
}

/** GET /pulls/{n}/reviews → reviews enviadas, la más nueva al final (como en GitHub). */
export function parseReviews(body: unknown): PrReview[] {
  if (!Array.isArray(body)) return [];
  const out: PrReview[] = [];
  for (const r of body) {
    const o = obj(r);
    const state = reviewStateOf(o.state);
    const login = str(obj(o.user).login, 60);
    if (!state || !login) continue;
    out.push({ id: int(o.id), login, state, body: str(o.body, MAX_COMMENT_CHARS), at: iso(o.submitted_at) });
  }
  return out;
}

/**
 * GET /pulls/{n}/comments → comentarios en líneas del diff. Los que quedaron fuera del diff actual (line null:
 * el código cambió después) no tienen dónde ir y se ven en GitHub.
 */
export function parseReviewComments(body: unknown): PrReviewComment[] {
  if (!Array.isArray(body)) return [];
  const out: PrReviewComment[] = [];
  for (const c of body) {
    const o = obj(c);
    const line = int(o.line);
    const path = str(o.path, 500);
    if (!line || !path) continue;
    out.push({
      id: int(o.id),
      login: str(obj(o.user).login, 60),
      path,
      line,
      side: o.side === 'LEFT' ? 'LEFT' : 'RIGHT',
      body: str(o.body, MAX_COMMENT_CHARS),
      at: iso(o.created_at),
    });
  }
  return out;
}

/** Corta un diff largo al final del último archivo que entra entero. */
export function clipPatch(patch: string, max = MAX_PATCH_CHARS): { patch: string; truncated: boolean } {
  if (patch.length <= max) return { patch, truncated: false };
  const cut = patch.lastIndexOf('\ndiff --git ', max);
  return { patch: cut > 0 ? patch.slice(0, cut + 1) : patch.slice(0, max), truncated: true };
}

/** Clave de una línea del diff para colgarle comentarios: archivo, lado y número. */
export function lineKey(path: string, side: DiffSide, line: number): string {
  return `${side}:${line}:${path}`;
}

/**
 * Lo que se manda a POST /pulls/{n}/reviews. GitHub pide texto para pedir cambios, y para comentar si no hay
 * comentarios en líneas; aprobar puede ir sin texto. Devuelve el código de error si falta algo.
 */
export function reviewPayload(input: {
  event: PrReviewEvent;
  body: string;
  comments: DraftComment[];
  commitId: string;
}): { ok: true; payload: Record<string, unknown> } | { ok: false; error: 'review_body_required' | 'too_many_comments' } {
  const body = input.body.trim();
  const comments = input.comments
    .map((c) => ({ ...c, body: c.body.trim() }))
    .filter((c) => c.body && c.path && c.line > 0);
  if (comments.length > MAX_DRAFT_COMMENTS) return { ok: false, error: 'too_many_comments' };
  if (!body && (input.event === 'REQUEST_CHANGES' || (input.event === 'COMMENT' && comments.length === 0))) {
    return { ok: false, error: 'review_body_required' };
  }
  const payload: Record<string, unknown> = { event: input.event };
  if (body) payload.body = body;
  if (input.commitId) payload.commit_id = input.commitId;
  if (comments.length) payload.comments = comments.map((c) => ({ path: c.path, line: c.line, side: c.side, body: c.body }));
  return { ok: true, payload };
}

/** Event de la review → el estado que queda en el vínculo del issue (track_issue_links.reviews). */
export function linkStateOf(event: PrReviewEvent): 'approved' | 'changes_requested' | 'commented' {
  return event === 'APPROVE' ? 'approved' : event === 'REQUEST_CHANGES' ? 'changes_requested' : 'commented';
}

/**
 * La cuenta de GitHub de Fleet con la que revisar un repo: la que lo tiene elegido; si ninguna, la primera (un token
 * puede ver repos que no se eligieron en Fleet). null sin cuentas.
 */
export function pickConnection<T extends { repos: string[] }>(conns: T[], repo: string): T | null {
  const r = repo.toLowerCase();
  return conns.find((c) => c.repos.some((x) => x.toLowerCase() === r)) ?? conns[0] ?? null;
}
