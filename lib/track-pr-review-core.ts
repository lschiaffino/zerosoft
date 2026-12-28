/**
 * Track › revisión de un pull request desde el issue (como Diffs de Linear): lo puro, sin red ni base. Lo usan el
 * servidor (lib/track-pr-review.ts) y el cliente (components/track/IssuePrReview.tsx). Los parsers reciben las
 * respuestas tal cual las da la API REST de GitHub.
 */

import type { DiffLine } from '@/lib/crew/types';
import { langFromPath, tokenLines, tokenizeCode, type CodeToken } from '@/lib/track-highlight';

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
  /** El repo de la rama del PR (owner/name): el mismo, o el fork de quien lo abrió. Ahí se aplican las sugerencias. */
  headRepo: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  /**
   * Si GitHub deja mergear (mergeable_state): clean, unstable (checks no obligatorios en rojo) y has_hooks se
   * mergean; dirty son conflictos; blocked, lo que pide la protección de la rama; behind, la rama está atrás;
   * unknown, GitHub todavía lo está calculando (se puede intentar).
   */
  mergeState: PrMergeState;
}

export type PrMergeState = 'clean' | 'unstable' | 'has_hooks' | 'dirty' | 'blocked' | 'behind' | 'draft' | 'unknown';
const MERGE_STATES: readonly PrMergeState[] = ['clean', 'unstable', 'has_hooks', 'dirty', 'blocked', 'behind', 'draft', 'unknown'];

/** Las tres formas de mergear de GitHub, en el orden de su botón. */
export type PrMergeMethod = 'merge' | 'squash' | 'rebase';
export const MERGE_METHODS: readonly PrMergeMethod[] = ['merge', 'squash', 'rebase'];
export const MERGE_METHOD_STORAGE = 'zs:track-pr-merge-method';

/**
 * Las formas de mergear que permite el repo (GET /repos/{o}/{r}: allow_merge_commit, allow_squash_merge,
 * allow_rebase_merge). Sin esos campos (un token que no los ve) o sin ninguna, las tres: GitHub dice que no si no.
 */
export function mergeMethodsOf(repo: unknown): PrMergeMethod[] {
  const r = obj(repo);
  const flags: Record<PrMergeMethod, unknown> = { merge: r.allow_merge_commit, squash: r.allow_squash_merge, rebase: r.allow_rebase_merge };
  const allowed = MERGE_METHODS.filter((m) => flags[m] !== false);
  return allowed.length ? allowed : [...MERGE_METHODS];
}

/**
 * Por qué no se puede mergear desde el tracker, o null si se puede (o se puede intentar). Un PR cerrado, mergeado o
 * en borrador no se mergea; con conflictos tampoco (se arreglan en GitHub o en la rama). Lo que pide la protección
 * de la rama (blocked) o una rama atrás (behind) se avisa pero se deja intentar: quien administra el repo puede
 * mergear igual, y si no, GitHub dice por qué.
 */
export function mergeBlockOf(pr: Pick<PrMeta, 'state' | 'draft' | 'mergeState'>): 'closed' | 'draft' | 'conflicts' | null {
  if (pr.state !== 'open') return 'closed';
  if (pr.draft || pr.mergeState === 'draft') return 'draft';
  if (pr.mergeState === 'dirty') return 'conflicts';
  return null;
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
  /** La primera línea si el comentario abarca varias (start_line de GitHub), o null. */
  startLine: number | null;
  side: DiffSide;
  body: string;
  at: string | null;
  /** El primer comentario del hilo si es una respuesta (GitHub apunta siempre al primero), o null. */
  replyTo: number | null;
}

/** Estado de un hilo de comentarios (GraphQL de GitHub: la API REST no dice si está resuelto). */
export interface PrThreadState {
  threadId: string;
  resolved: boolean;
  canResolve: boolean;
  canUnresolve: boolean;
}

export interface PrReviewData {
  pr: PrMeta;
  patch: string;
  truncated: boolean;
  reviews: PrReview[];
  comments: PrReviewComment[];
  /** Hilos por id del primer comentario. Vacío si GitHub no contestó el GraphQL: se ven, sin resolver desde acá. */
  threads: Record<string, PrThreadState>;
  /** La cuenta de GitHub con la que la persona revisa (la de Fleet). */
  viewer: string;
  /** Las formas de mergear que permite el repo. */
  mergeMethods: PrMergeMethod[];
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
    headRepo: str(obj(obj(b.head).repo).full_name, 200) || repo,
    baseRef: str(obj(b.base).ref, 255),
    additions: int(b.additions),
    deletions: int(b.deletions),
    changedFiles: int(b.changed_files),
    mergeState: (MERGE_STATES as readonly string[]).includes(String(b.mergeable_state)) ? (b.mergeable_state as PrMergeState) : 'unknown',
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
 * GET /pulls/{n}/comments → comentarios en líneas del diff y sus respuestas. Un hilo que quedó fuera del diff actual
 * (line null en el primero: el código cambió después) no tiene dónde ir y se ve en GitHub; las respuestas van con su
 * primer comentario aunque su line venga vacía.
 */
export function parseReviewComments(body: unknown): PrReviewComment[] {
  if (!Array.isArray(body)) return [];
  const out: PrReviewComment[] = [];
  for (const c of body) {
    const o = obj(c);
    const line = int(o.line);
    const path = str(o.path, 500);
    const replyTo = int(o.in_reply_to_id) || null;
    if (!path || (!line && !replyTo)) continue;
    out.push({
      id: int(o.id),
      login: str(obj(o.user).login, 60),
      path,
      line,
      startLine: int(o.start_line) && int(o.start_line) < line ? int(o.start_line) : null,
      side: o.side === 'LEFT' ? 'LEFT' : 'RIGHT',
      body: str(o.body, MAX_COMMENT_CHARS),
      at: iso(o.created_at),
      replyTo,
    });
  }
  return out;
}

/**
 * Los hilos del PR con su estado, de a 100 (con su primer comentario para cruzarlos con la API REST). `after` es el
 * cursor de la página anterior (ver nextThreadsCursor); sin él, la primera.
 */
export const THREADS_QUERY = `query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviewThreads(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { id isResolved viewerCanResolve viewerCanUnresolve comments(first: 1) { nodes { databaseId } } }
      }
    }
  }
}`;

export const RESOLVE_MUTATION = `mutation($threadId: ID!) {
  resolveReviewThread(input: { threadId: $threadId }) { thread { id isResolved viewerCanResolve viewerCanUnresolve } }
}`;

export const UNRESOLVE_MUTATION = `mutation($threadId: ID!) {
  unresolveReviewThread(input: { threadId: $threadId }) { thread { id isResolved viewerCanResolve viewerCanUnresolve } }
}`;

/** Un id de nodo de GitHub (PRRT_…): letras, números y unos pocos signos. */
export function isThreadId(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9_=+/-]{4,120}$/.test(v);
}

function threadStateOf(n: Obj): PrThreadState | null {
  if (!isThreadId(n.id)) return null;
  return { threadId: n.id, resolved: n.isResolved === true, canResolve: n.viewerCanResolve === true, canUnresolve: n.viewerCanUnresolve === true };
}

/** Respuesta de THREADS_QUERY → hilos por id del primer comentario. */
export function parseReviewThreads(body: unknown): Record<string, PrThreadState> {
  const nodes = obj(obj(obj(obj(obj(body).data).repository).pullRequest).reviewThreads).nodes;
  const out: Record<string, PrThreadState> = {};
  if (!Array.isArray(nodes)) return out;
  for (const raw of nodes) {
    const n = obj(raw);
    const first = obj((obj(n.comments).nodes as unknown[] | undefined)?.[0]);
    const root = int(first.databaseId);
    const state = threadStateOf(n);
    if (root && state) out[String(root)] = state;
  }
  return out;
}

/** Respuesta de THREADS_QUERY → el cursor de la página siguiente de hilos, o null si era la última. */
export function nextThreadsCursor(body: unknown): string | null {
  const info = obj(obj(obj(obj(obj(obj(body).data).repository).pullRequest).reviewThreads).pageInfo);
  return info.hasNextPage === true && typeof info.endCursor === 'string' && info.endCursor ? info.endCursor.slice(0, 200) : null;
}

/** Hasta cuántas páginas de 100 se leen de cada lista de un PR (comentarios, reviews, hilos): 1000 de cada una. */
export const MAX_PR_PAGES = 10;

/**
 * La última página según el header Link de una lista REST de GitHub (rel="last"); 1 si no hay más o si el número no
 * es creíble. Solo se usa el número: las páginas se piden siempre a la ruta de la API, nunca a la URL que vino.
 */
export function lastPageOf(link: string | null): number {
  const m = /<([^>]+)>;\s*rel="last"/.exec(link ?? '');
  const n = m ? Number(/[?&]page=(\d{1,6})(?:&|$)/.exec(m[1])?.[1]) : 1;
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/** Respuesta de RESOLVE_MUTATION o UNRESOLVE_MUTATION → el hilo como quedó. */
export function parseThreadMutation(body: unknown): PrThreadState | null {
  const data = obj(obj(body).data);
  const payload = obj(data.resolveReviewThread ?? data.unresolveReviewThread);
  return threadStateOf(obj(payload.thread));
}

/**
 * Error de GraphQL (GitHub contesta 200 con errors) → código de Track. FORBIDDEN: el token no puede escribir;
 * NOT_FOUND: no ve el PR o el hilo.
 */
export function graphqlErrorOf(body: unknown): 'github_no_write' | 'pr_not_found' | 'github_rate_limited' | 'github_error' | null {
  const errors = obj(body).errors;
  if (!Array.isArray(errors) || errors.length === 0) return null;
  const types = errors.map((e) => String(obj(e).type ?? '').toUpperCase());
  const text = errors.map((e) => String(obj(e).message ?? '')).join(' ');
  if (types.includes('FORBIDDEN') || /not accessible|permission/i.test(text)) return 'github_no_write';
  if (types.includes('NOT_FOUND')) return 'pr_not_found';
  if (types.includes('RATE_LIMITED')) return 'github_rate_limited';
  return 'github_error';
}

/**
 * Un cambio sugerido como lo escribe GitHub: un bloque ```suggestion con el texto que reemplaza la línea. Quien
 * abrió el PR lo aplica desde GitHub con un clic.
 */
export function suggestionBlock(code: string): string {
  return '```suggestion\n' + code + '\n```';
}

/** El cuerpo de un comentario partido en texto y cambios sugeridos, para mostrar la sugerencia como un diff chico. */
export function splitSuggestions(body: string): Array<{ kind: 'text' | 'suggestion'; text: string }> {
  const out: Array<{ kind: 'text' | 'suggestion'; text: string }> = [];
  const re = /^```suggestion[^\S\n]*\n([\s\S]*?)^```[^\S\n]*$/gm;
  let last = 0;
  for (let m = re.exec(body); m; m = re.exec(body)) {
    const before = body.slice(last, m.index).trim();
    if (before) out.push({ kind: 'text', text: before });
    out.push({ kind: 'suggestion', text: m[1].replace(/\n$/, '') });
    last = m.index + m[0].length;
  }
  const rest = body.slice(last).trim();
  if (rest) out.push({ kind: 'text', text: rest });
  return out;
}

/** Corta un diff largo al final del último archivo que entra entero. */
export function clipPatch(patch: string, max = MAX_PATCH_CHARS): { patch: string; truncated: boolean } {
  if (patch.length <= max) return { patch, truncated: false };
  const cut = patch.lastIndexOf('\ndiff --git ', max);
  return { patch: cut > 0 ? patch.slice(0, cut + 1) : patch.slice(0, max), truncated: true };
}

/** Una fila de la vista dividida: el encabezado de un bloque, o la línea de antes (izquierda) y la de después (derecha). */
export type SplitRow = { kind: 'hunk'; text: string } | { kind: 'pair'; left: DiffLine | null; right: DiffLine | null };

/** Las dos vistas del diff (como GitHub y Linear); la elegida queda guardada en el navegador. */
export type DiffView = 'unified' | 'split';
export const DIFF_VIEW_STORAGE = 'zs:track-pr-diff-view';

/**
 * El diff unificado en filas de la vista dividida: el contexto va a los dos lados; una tanda de líneas quitadas
 * seguida de una de agregadas se aparea de a una (la quitada a la izquierda, la agregada a la derecha) y lo que
 * sobra de la más larga queda solo, con el otro lado vacío.
 */
export function splitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let dels: DiffLine[] = [];
  let adds: DiffLine[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(dels.length, adds.length); i++) rows.push({ kind: 'pair', left: dels[i] ?? null, right: adds[i] ?? null });
    dels = [];
    adds = [];
  };
  for (const l of lines) {
    if (l.kind === 'del') {
      // Una quitada después de agregadas empieza otra tanda.
      if (adds.length) flush();
      dels.push(l);
    } else if (l.kind === 'add') {
      adds.push(l);
    } else {
      flush();
      rows.push(l.kind === 'hunk' ? { kind: 'hunk', text: l.text } : { kind: 'pair', left: l, right: l });
    }
  }
  flush();
  return rows;
}

/**
 * Cuántas cifras tiene el número de línea más largo del archivo (mínimo 2): la vista dividida le da a la columna
 * de números ese ancho y no uno fijo, así un archivo corto no deja una franja vacía entre el margen y el código.
 */
export function lineNoDigits(lines: DiffLine[]): number {
  let max = 0;
  for (const l of lines) max = Math.max(max, l.oldNo ?? 0, l.newNo ?? 0);
  return Math.max(2, String(max).length);
}

/**
 * El resaltado de sintaxis de un archivo del diff, alineado con sus líneas (null en los encabezados @@). Cada lado
 * se lee seguido dentro de su bloque (antes: contexto y quitadas; después: contexto y agregadas), así un comentario
 * o un string de varias líneas queda marcado entero; el contexto toma el de después. Sin lenguaje conocido, null.
 */
export function diffTokens(path: string, lines: DiffLine[]): Array<CodeToken[] | null> | null {
  const lang = langFromPath(path);
  if (!lang) return null;
  const out: Array<CodeToken[] | null> = lines.map(() => null);
  const sideOf = (keep: (l: DiffLine) => boolean) => {
    let idx: number[] = [];
    const flush = () => {
      if (!idx.length) return;
      const rows = tokenLines(tokenizeCode(idx.map((i) => lines[i].text).join('\n'), lang));
      idx.forEach((i, n) => {
        out[i] = rows[n] ?? [];
      });
      idx = [];
    };
    lines.forEach((l, i) => {
      if (l.kind === 'hunk') flush();
      else if (keep(l)) idx.push(i);
    });
    flush();
  };
  sideOf((l) => l.kind === 'del' || l.kind === 'ctx');
  // El de después pisa el contexto que también pasó por el de antes.
  sideOf((l) => l.kind === 'add' || l.kind === 'ctx');
  return out;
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

/**
 * El cambio sugerido que se puede aplicar de un comentario: el texto de su único bloque ```suggestion (vacío borra
 * las líneas), o null si no tiene ninguno o tiene más de uno (GitHub tampoco aplica esos).
 */
export function suggestionOf(body: string): string | null {
  const parts = splitSuggestions(body).filter((p) => p.kind === 'suggestion');
  return parts.length === 1 ? parts[0].text : null;
}

/**
 * Aplica un cambio sugerido al archivo de la rama: reemplaza las líneas start..end (desde 1) por el texto sugerido,
 * con los fines de línea del archivo (\r\n si los usa) y su salto final. null si las líneas ya no están.
 */
export function applySuggestionText(file: string, start: number, end: number, suggestion: string): string | null {
  const eol = file.includes('\r\n') ? '\r\n' : '\n';
  const trailing = file.endsWith('\n');
  const lines = (trailing ? file.slice(0, file.endsWith('\r\n') ? -2 : -1) : file).split(/\r?\n/);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > lines.length) return null;
  const replacement = suggestion === '' ? [] : suggestion.split(/\r?\n/);
  const next = [...lines.slice(0, start - 1), ...replacement, ...lines.slice(end)];
  if (!next.length) return '';
  return next.join(eol) + (trailing ? eol : '');
}

/** Cuántas sugerencias entran en un solo commit desde la revisión. */
export const MAX_BATCH_SUGGESTIONS = 25;

/** Un cambio sugerido listo para aplicar: el archivo, las líneas que reemplaza (desde 1) y el texto nuevo. */
export interface SuggestionEdit {
  path: string;
  start: number;
  end: number;
  text: string;
}

/**
 * Agrupa los cambios de una tanda por archivo, cada grupo de abajo hacia arriba (así aplicar uno no corre las líneas
 * de los demás). null si dos cambios del mismo archivo tocan alguna línea en común: GitHub tampoco los junta.
 */
export function groupSuggestionEdits(edits: SuggestionEdit[]): Map<string, SuggestionEdit[]> | null {
  const byPath = new Map<string, SuggestionEdit[]>();
  for (const e of edits) byPath.set(e.path, [...(byPath.get(e.path) ?? []), e]);
  for (const [path, list] of byPath) {
    const sorted = [...list].sort((a, b) => b.start - a.start);
    for (let i = 1; i < sorted.length; i++) if (sorted[i].end >= sorted[i - 1].start) return null;
    byPath.set(path, sorted);
  }
  return byPath;
}

/** Aplica los cambios de un archivo (ya ordenados de abajo hacia arriba), o null si alguno ya no tiene sus líneas. */
export function applySuggestionEdits(file: string, edits: SuggestionEdit[]): string | null {
  let text: string | null = file;
  for (const e of edits) {
    text = applySuggestionText(text, e.start, e.end, e.text);
    if (text === null) return null;
  }
  return text;
}

/** El modo de git de un archivo que se puede cambiar desde acá (normal o ejecutable); otro (symlink, submódulo) no. */
export function blobModeOf(mode: unknown): '100644' | '100755' | null {
  return mode === '100644' || mode === '100755' ? mode : null;
}

/** El mensaje del commit de una tanda, como el de GitHub: cuántas y de quién. */
export function batchCommitMessage(count: number, logins: string[]): string {
  const who = [...new Set(logins.filter(Boolean))];
  const head = count === 1 ? 'Apply suggestion from code review' : `Apply ${count} suggestions from code review`;
  return who.length ? `${head}\n\nSuggested by ${who.map((l) => `@${l}`).join(', ')}` : head;
}

/**
 * Un pull request que le pide review a la persona en GitHub (la cola de Reviews de My issues), aunque no esté
 * vinculado a ningún issue. issue: el issue visible del workspace al que ya está vinculado, si hay uno.
 */
export interface PrReviewRequest {
  repo: string;
  number: number;
  title: string;
  url: string;
  author: string;
  draft: boolean;
  updatedAt: string | null;
  issue?: { id: string; identifier: string } | null;
}

/** La búsqueda de GitHub de esa cola: PRs abiertos con un pedido de review para el dueño del token (o un equipo suyo). */
export const REVIEW_REQUESTS_QUERY = 'is:pr is:open archived:false review-requested:@me';
export const MAX_REVIEW_REQUESTS = 50;

/** Owner/name como los acepta GitHub (el dueño sin puntos; el repo sin ser '.' ni '..'), igual que isRepoName de Fleet. */
const REPO_RE = /^[A-Za-z0-9-]{1,39}\/(?!\.\.?$)[A-Za-z0-9_.-]{1,100}$/;

/** El repo de una URL de la API (https://api.github.com/repos/owner/name) → owner/name, o '' si tiene otra forma. */
function repoOfApiUrl(url: string): string {
  const m = /^https:\/\/api\.github\.com\/repos\/([^/]+)\/([^/]+)$/.exec(url);
  const repo = m ? `${m[1]}/${m[2]}` : '';
  return REPO_RE.test(repo) ? repo : '';
}

/** GET /search/issues?q=… → los pull requests abiertos (los issues comunes y las formas raras quedan afuera), sin repetir. */
export function parseReviewRequests(body: unknown): PrReviewRequest[] {
  const items = obj(body).items;
  if (!Array.isArray(items)) return [];
  const out: PrReviewRequest[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const it = obj(raw);
    if (!it.pull_request || it.state === 'closed') continue;
    const repo = repoOfApiUrl(str(it.repository_url, 300));
    const number = int(it.number);
    if (!repo || number < 1) continue;
    const key = `${repo.toLowerCase()}#${number}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      repo,
      number,
      title: str(it.title, 300),
      url: str(it.html_url, 500),
      author: str(obj(it.user).login, 60),
      draft: it.draft === true,
      updatedAt: iso(it.updated_at),
    });
    if (out.length >= MAX_REVIEW_REQUESTS) break;
  }
  return out;
}

/** El repo y el número de una revisión suelta (/api/track/reviews/{owner}/{repo}/{n}), o null si no tienen forma de PR. */
export function reviewTargetOf(owner: string, repo: string, number: string): { repo: string; number: number } | null {
  const full = `${owner}/${repo}`;
  if (!REPO_RE.test(full)) return null;
  if (!/^\d{1,9}$/.test(number) || Number(number) < 1) return null;
  return { repo: full, number: Number(number) };
}
