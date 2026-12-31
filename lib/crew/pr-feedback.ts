/**
 * Crew: lo que dice el pull request de una tarea (checks en rojo y comentarios), leído de GitHub con el token de quien
 * creó la tarea. Server-only. Solo lee: nunca escribe en GitHub ni en la base.
 *
 * Por pedido: el PR (para saber su último commit), las corridas de Actions de ese commit y los jobs que fallaron (con
 * el final de su log), los estados de commit de otros CI, y los comentarios en líneas, las reviews y la conversación.
 * Permisos de un token fine-grained: Actions y Commit statuses (los checks), Pull requests e Issues (los comentarios),
 * todos de lectura; los mismos que pide Fleet. Lo que el token no puede leer vuelve en `unavailable`, sin fallar.
 *
 * FLEET_FAKE=1 y un token "fake…": respuestas de mentira, sin red (e2e y modo offline).
 */
import { fleetFake } from '../fleet/http';
import { THREADS_QUERY, parseReviewThreads } from '../track-pr-review-core';
import { CrewError, FEEDBACK_LIMITS, cleanJobLog, clip, type PrCheck, type PrComment, type PrFeedback } from './types';

const API = 'https://api.github.com';
/** Lo más que se lee de un log de job antes de cortar (los logs grandes pesan megas; importa el final). */
const LOG_READ_MAX = 8 * 1024 * 1024;
const LOG_KEEP = 64 * 1024;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const FAILED = new Set(['failure', 'timed_out', 'startup_failure']);

/** Corridas de Actions que fallaron (de `GET /actions/runs`). */
export function failedRunIds(runs: unknown): number[] {
  return arr(obj(runs).workflow_runs)
    .map(obj)
    .filter((r) => FAILED.has(str(r.conclusion)))
    .map((r) => num(r.id))
    .filter((id): id is number => id !== null);
}

/** Jobs que fallaron de una corrida (de `GET /actions/runs/{id}/jobs`), sin log todavía. */
export function failedJobs(jobs: unknown, runName = ''): Array<PrCheck & { jobId: number }> {
  return arr(obj(jobs).jobs)
    .map(obj)
    .filter((j) => FAILED.has(str(j.conclusion)) && num(j.id) !== null)
    .map((j) => {
      const name = str(j.name) || 'job';
      return {
        jobId: num(j.id)!,
        id: `job:${num(j.id)}`,
        name: clip(runName && runName !== name ? `${runName} / ${name}` : name, 200),
        url: str(j.html_url),
        steps: arr(j.steps)
          .map(obj)
          .filter((s) => FAILED.has(str(s.conclusion)))
          .map((s) => clip(str(s.name), 120))
          .filter(Boolean)
          .slice(0, 3),
        log: '',
      };
    });
}

/** Estados de commit en rojo (de `GET /commits/{sha}/status`): otros CI, como un deploy de preview. */
export function failedStatuses(status: unknown): PrCheck[] {
  return arr(obj(status).statuses)
    .map(obj)
    .filter((s) => (str(s.state) === 'failure' || str(s.state) === 'error') && str(s.context))
    .map((s) => ({
      id: `status:${clip(str(s.context), 200)}`,
      name: clip([str(s.context), str(s.description)].filter(Boolean).join(': '), 300),
      url: /^https:\/\//.test(str(s.target_url)) ? str(s.target_url) : '',
      steps: [],
      log: '',
    }));
}

function authorOf(c: Json): string {
  return clip(str(obj(c.user).login), 60);
}

/**
 * Los comentarios del PR, los más nuevos primero: en líneas del código (`/pulls/{n}/comments`), reviews con texto
 * (`/pulls/{n}/reviews`) y la conversación (`/issues/{n}/comments`). Las respuestas en un hilo de línea van como
 * comentarios sueltos del mismo archivo. Los de un hilo que ya se resolvió en GitHub (`resolved`: el id del primer
 * comentario de cada hilo resuelto) no van: ya se atendieron y el agente los volvería a tocar.
 */
export function parseComments(inline: unknown, reviews: unknown, conversation: unknown, resolved: ReadonlySet<number> = new Set()): PrComment[] {
  const out: PrComment[] = [];
  for (const c of arr(inline).map(obj)) {
    const id = num(c.id);
    const body = str(c.body).trim();
    if (id === null || !body) continue;
    const root = num(c.in_reply_to_id) ?? id;
    if (resolved.has(root)) continue;
    out.push({
      id: `inline:${id}`,
      kind: 'inline',
      author: authorOf(c),
      path: clip(str(c.path), 500),
      line: num(c.line) ?? num(c.original_line),
      body: clip(body, FEEDBACK_LIMITS.comment),
      url: str(c.html_url),
      createdAt: str(c.created_at),
    });
  }
  for (const r of arr(reviews).map(obj)) {
    const id = num(r.id);
    const body = str(r.body).trim();
    if (id === null || !body || str(r.state) === 'PENDING') continue;
    out.push({ id: `review:${id}`, kind: 'review', author: authorOf(r), path: '', line: null, body: clip(body, FEEDBACK_LIMITS.comment), url: str(r.html_url), createdAt: str(r.submitted_at) });
  }
  for (const c of arr(conversation).map(obj)) {
    const id = num(c.id);
    const body = str(c.body).trim();
    if (id === null || !body) continue;
    out.push({ id: `comment:${id}`, kind: 'comment', author: authorOf(c), path: '', line: null, body: clip(body, FEEDBACK_LIMITS.comment), url: str(c.html_url), createdAt: str(c.created_at) });
  }
  return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)).slice(0, FEEDBACK_LIMITS.comments);
}

/** Los hilos de comentarios en líneas ya resueltos, por el id de su primer comentario (respuesta de THREADS_QUERY). */
export function resolvedThreadRoots(body: unknown): Set<number> {
  const out = new Set<number>();
  for (const [root, state] of Object.entries(parseReviewThreads(body))) if (state.resolved) out.add(Number(root));
  return out;
}

function headers(token: string): Record<string, string> {
  return {
    authorization: `Bearer ${token}`,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'zerosoft-crew',
  };
}

async function fetchOk(token: string, path: string): Promise<Response> {
  const res = await fetch(`${API}${path}`, { headers: headers(token), signal: AbortSignal.timeout(15_000), cache: 'no-store' });
  if (res.status === 401) throw new CrewError('github_unauthorized', 400);
  if (res.status === 403 || res.status === 429) throw new CrewError(res.headers.get('x-ratelimit-remaining') === '0' || res.status === 429 ? 'github_rate_limited' : 'github_no_read', 400);
  if (res.status === 404) throw new CrewError('pr_not_found', 404);
  if (!res.ok) throw new CrewError('github_error', 502);
  return res;
}

async function get(token: string, path: string): Promise<unknown> {
  return (await fetchOk(token, path)).json();
}

/** La última página según el header Link de GitHub (`rel="last"`); 1 si no hay más o si el número no es creíble. */
export function lastPage(link: string | null): number {
  const m = /<([^>]+)>;\s*rel="last"/.exec(link ?? '');
  if (!m) return 1;
  try {
    const n = Number(new URL(m[1]).searchParams.get('page'));
    return Number.isInteger(n) && n > 1 && n <= 10_000 ? n : 1;
  } catch {
    return 1;
  }
}

/**
 * Una lista de GitHub que viene de la más vieja a la más nueva y no se puede invertir (reviews, conversación): si
 * tiene más de una página, se leen las dos últimas (las más nuevas) en vez de quedarse con las primeras 100.
 * Solo se toma el número de página del Link: los pedidos van siempre a `path` en la API, nunca a la URL que vino.
 */
async function getNewest(token: string, path: string): Promise<unknown[]> {
  const res = await fetchOk(token, path);
  const first = arr(await res.json());
  const last = lastPage(res.headers.get('link'));
  if (last <= 1) return first;
  const at = (page: number) => get(token, `${path}${path.includes('?') ? '&' : '?'}page=${page}`);
  try {
    const [prev, tail] = await Promise.all([last - 1 > 1 ? at(last - 1) : Promise.resolve(first), at(last)]);
    return [...arr(prev), ...arr(tail)];
  } catch {
    // Si las del final no se pueden leer (límite de GitHub), queda la primera, como antes.
    return first;
  }
}

/** Qué hilos del PR están resueltos (solo existe en GraphQL). Si no se puede leer, ninguno: se muestran todos. */
async function resolvedThreads(token: string, repo: string, number: number): Promise<Set<number>> {
  const [owner, name] = repo.split('/');
  try {
    const res = await fetch(`${API}/graphql`, {
      method: 'POST',
      headers: { ...headers(token), 'content-type': 'application/json' },
      body: JSON.stringify({ query: THREADS_QUERY, variables: { owner, name, number } }),
      signal: AbortSignal.timeout(15_000),
      cache: 'no-store',
    });
    return res.ok ? resolvedThreadRoots(await res.json()) : new Set();
  } catch {
    return new Set();
  }
}

/** El final del log de un job (GitHub responde con una redirección a un texto plano). '' si no se puede leer. */
async function jobLog(token: string, repo: string, jobId: number, secrets: readonly string[]): Promise<string> {
  try {
    const res = await fetch(`${API}/repos/${repo}/actions/jobs/${jobId}/logs`, { headers: headers(token), redirect: 'follow', signal: AbortSignal.timeout(20_000), cache: 'no-store' });
    if (!res.ok || !res.body) return '';
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let keep = '';
    let read = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      read += value.byteLength;
      keep = (keep + decoder.decode(value, { stream: true })).slice(-LOG_KEEP);
      if (read > LOG_READ_MAX) {
        await reader.cancel().catch(() => null);
        break;
      }
    }
    return cleanJobLog(keep, secrets);
  } catch {
    return '';
  }
}

function fakeFeedback(): PrFeedback {
  return {
    checks: [
      {
        id: 'job:9001',
        name: 'CI / test',
        url: 'https://github.com/acme/web/actions/runs/1/job/9001',
        steps: ['Run npm test'],
        log: 'FAIL tests/sum.test.ts > adds two numbers\nAssertionError: expected 4 to be 3\n  at tests/sum.test.ts:4:20\nTests  1 failed | 11 passed',
      },
    ],
    // Un hilo resuelto (7003 y su respuesta 7004) que no tiene que aparecer.
    comments: parseComments(
      [
        { id: 7001, user: { login: 'reviewer' }, path: 'src/sum.ts', line: 2, body: 'This should reuse the shared add() helper.', html_url: 'https://github.com/acme/web/pull/101#discussion_r7001', created_at: '2026-12-01T10:05:00Z' },
        { id: 7003, user: { login: 'reviewer' }, path: 'src/sum.ts', line: 5, body: 'Rename tmp to total.', html_url: 'https://github.com/acme/web/pull/101#discussion_r7003', created_at: '2026-12-01T09:50:00Z' },
        { id: 7004, in_reply_to_id: 7003, user: { login: 'reviewer' }, path: 'src/sum.ts', line: 5, body: 'Done, thanks.', html_url: 'https://github.com/acme/web/pull/101#discussion_r7004', created_at: '2026-12-01T09:55:00Z' },
      ],
      [],
      [{ id: 7002, user: { login: 'reviewer' }, body: 'Please add a test for negative numbers too.', html_url: 'https://github.com/acme/web/pull/101#issuecomment-7002', created_at: '2026-12-01T10:00:00Z' }],
      new Set([7003]),
    ),
    unavailable: [],
  };
}

/** Los checks en rojo del último commit del PR y sus comentarios. Solo lectura. */
export async function readPrFeedback(token: string, repo: string, number: number, secrets: readonly string[] = []): Promise<PrFeedback> {
  if (fleetFake() && token.startsWith('fake')) return fakeFeedback();
  const base = `/repos/${repo}`;
  const pull = obj(await get(token, `${base}/pulls/${number}`));
  const sha = str(obj(pull.head).sha);
  const unavailable: PrFeedback['unavailable'] = [];

  const checks = (async (): Promise<PrCheck[]> => {
    if (!/^[0-9a-f]{40}$/.test(sha)) return [];
    const [runs, status] = await Promise.all([
      get(token, `${base}/actions/runs?head_sha=${sha}&per_page=50`).catch(() => null),
      get(token, `${base}/commits/${sha}/status?per_page=100`).catch(() => null),
    ]);
    if (runs === null && status === null) unavailable.push('checks');
    const runList = arr(obj(runs).workflow_runs).map(obj);
    const jobs: Array<PrCheck & { jobId: number }> = [];
    for (const runId of failedRunIds(runs).slice(0, 5)) {
      const run = runList.find((r) => num(r.id) === runId);
      const j = await get(token, `${base}/actions/runs/${runId}/jobs?filter=latest&per_page=50`).catch(() => null);
      jobs.push(...failedJobs(j, str(run?.name)));
      if (jobs.length >= FEEDBACK_LIMITS.checks) break;
    }
    const withLogs = await Promise.all(
      jobs.slice(0, FEEDBACK_LIMITS.checks).map(async ({ jobId, ...c }) => ({ ...c, log: await jobLog(token, repo, jobId, secrets) })),
    );
    return [...withLogs, ...failedStatuses(status)].slice(0, FEEDBACK_LIMITS.checks);
  })();

  const comments = (async (): Promise<PrComment[]> => {
    const [inline, reviews, conversation, resolved] = await Promise.all([
      get(token, `${base}/pulls/${number}/comments?sort=created&direction=desc&per_page=100`).catch(() => null),
      getNewest(token, `${base}/pulls/${number}/reviews?per_page=100`).catch(() => null),
      getNewest(token, `${base}/issues/${number}/comments?per_page=100`).catch(() => null),
      resolvedThreads(token, repo, number),
    ]);
    if (inline === null && reviews === null && conversation === null) unavailable.push('comments');
    return parseComments(inline, reviews, conversation, resolved);
  })();

  const [c, m] = await Promise.all([checks, comments]);
  return { checks: c, comments: m, unavailable };
}
