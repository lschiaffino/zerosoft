/**
 * Crew: GitHub desde el servidor, con el token de la cuenta de GitHub que la persona conectó en Fleet. Server-only.
 *
 * El pull request se arma con la API de datos de git (blobs, árbol, commit, ref) sobre el commit base de la tarea:
 * así el token nunca entra a la VM del agente. Permisos que necesita un token fine-grained: Contents (lectura y
 * escritura), Pull requests (lectura y escritura) y Metadata. Con uno de solo lectura (el que pide Fleet) el PR
 * falla con `github_no_write`.
 *
 * FLEET_FAKE=1 y un token "fake…": respuestas de mentira, sin red (e2e y modo offline).
 */
import { fleetFake } from '../fleet/http';
import { CrewError, GH_ISSUE_LIMITS, ghIssueQuery, isRepoName, parseGhIssue, parseGhIssues, type ChangedFile, type GhIssue, type GhIssueOption } from './types';

const API = 'https://api.github.com';

function isFake(token: string): boolean {
  return fleetFake() && token.startsWith('fake');
}

function headers(token: string): Record<string, string> {
  return {
    authorization: `Bearer ${token}`,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'zerosoft-crew',
    'content-type': 'application/json',
  };
}

async function gh<T>(token: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: init.method ?? 'GET',
    headers: headers(token),
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(20_000),
    cache: 'no-store',
  });
  if (res.status === 401) throw new CrewError('github_unauthorized', 400);
  if (res.status === 403 || res.status === 429) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    throw new CrewError(remaining === '0' || res.status === 429 ? 'github_rate_limited' : 'github_no_write', 400);
  }
  if (res.status === 404) throw new CrewError('repo_not_found', 400);
  if (res.status === 422) {
    const body = (await res.json().catch(() => ({}))) as { message?: string; errors?: Array<{ message?: string }> };
    const text = `${body.message ?? ''} ${(body.errors ?? []).map((e) => e.message ?? '').join(' ')}`;
    if (/pull request already exists/i.test(text)) throw new CrewError('pr_exists', 409);
    if (/workflow/i.test(text)) throw new CrewError('github_workflow_scope', 400);
    throw new CrewError('github_rejected', 400);
  }
  if (!res.ok) throw new CrewError('github_error', 502);
  return (await res.json()) as T;
}

export interface RepoInfo {
  defaultBranch: string;
  canPush: boolean;
  private: boolean;
}

/** El repo existe y el token lo ve. */
export async function repoInfo(token: string, repo: string): Promise<RepoInfo> {
  if (!isRepoName(repo)) throw new CrewError('repo_not_found', 400);
  if (isFake(token)) {
    if (token === 'fake-bad') throw new CrewError('github_unauthorized', 400);
    return { defaultBranch: 'main', canPush: true, private: true };
  }
  const r = await gh<{ default_branch?: string; private?: boolean; permissions?: { push?: boolean } }>(token, `/repos/${repo}`);
  return { defaultBranch: r.default_branch || 'main', canPush: r.permissions?.push === true, private: r.private === true };
}

/** La rama existe en el repo. */
export async function branchExists(token: string, repo: string, branch: string): Promise<boolean> {
  if (isFake(token)) return branch !== 'does-not-exist';
  try {
    await gh(token, `/repos/${repo}/branches/${encodeURIComponent(branch)}`);
    return true;
  } catch (err) {
    if (err instanceof CrewError && err.code === 'repo_not_found') return false;
    throw err;
  }
}

/**
 * Las rutas de los archivos del repo en una rama (solo rutas, sin contenido), para que el coordinador sepa dónde está
 * cada cosa al repartir. Sin carpetas que no son código (dependencias, builds) y hasta `max` rutas.
 */
export async function repoFiles(token: string, repo: string, branch: string, max = 2000): Promise<string[]> {
  if (!isRepoName(repo)) throw new CrewError('repo_not_found', 400);
  if (isFake(token)) return ['README.md', 'package.json', 'src/app.ts', 'src/login.ts', 'tests/login.test.ts'];
  const r = await gh<{ tree?: Array<{ path?: unknown; type?: unknown }> }>(token, `/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  const skip = /(^|\/)(node_modules|vendor|dist|build|\.next|\.git)\//;
  const out: string[] = [];
  for (const e of r.tree ?? []) {
    if (out.length >= max) break;
    if (e.type === 'blob' && typeof e.path === 'string' && !skip.test(e.path)) out.push(e.path);
  }
  return out;
}

/** Issues de mentira para FLEET_FAKE (e2e y modo offline). Incluye un PR, que la lista tiene que saltear. */
function fakeIssues(repo: string): unknown[] {
  const at = '2026-12-01T12:00:00Z';
  const mk = (n: number, title: string, body: string, labels: string[] = [], extra: Record<string, unknown> = {}) => ({
    number: n,
    title,
    body,
    html_url: `https://github.com/${repo}/${extra.pull_request ? 'pull' : 'issues'}/${n}`,
    user: { login: 'octo' },
    labels: labels.map((name) => ({ name })),
    comments: 2,
    updated_at: at,
    ...extra,
  });
  return [
    mk(12, 'Login button does nothing on Safari', 'Steps: open /login in Safari 17 and press the button. Nothing happens.', ['bug']),
    mk(11, 'Bump the README badges', '', [], { pull_request: { url: 'x' } }),
    mk(7, 'Add a dark mode toggle to settings', 'The settings page should let people pick light or dark.', ['enhancement', 'ui']),
  ];
}

/**
 * Los issues abiertos del repo (los más recientes primero), o los que coinciden con `q`: un número trae ese issue
 * (abierto o no), palabras buscan en los abiertos. Sin descripciones. Solo lectura.
 */
export async function listIssues(token: string, repo: string, q = ''): Promise<GhIssueOption[]> {
  if (!isRepoName(repo)) throw new CrewError('repo_not_found', 400);
  const query = ghIssueQuery(q);
  if (isFake(token)) {
    const all = parseGhIssues(fakeIssues(repo), repo);
    if (!query) return all;
    if ('number' in query) return all.filter((i) => i.number === query.number);
    const words = query.words.toLowerCase().split(' ');
    return all.filter((i) => words.every((w) => i.title.toLowerCase().includes(w)));
  }
  if (query && 'number' in query) {
    try {
      const one = parseGhIssue(await gh(token, `/repos/${repo}/issues/${query.number}`), repo);
      if (!one) return [];
      const { body: _body, ...option } = one;
      return [option];
    } catch (err) {
      if (err instanceof CrewError && err.code === 'repo_not_found') return [];
      throw err;
    }
  }
  if (query) {
    const sq = encodeURIComponent(`repo:${repo} is:issue is:open ${query.words}`);
    return parseGhIssues(await gh(token, `/search/issues?q=${sq}&per_page=${GH_ISSUE_LIMITS.list}`), repo);
  }
  // per_page de más: los PRs abiertos también vienen en esta lista y se saltean.
  return parseGhIssues(await gh(token, `/repos/${repo}/issues?state=open&sort=updated&direction=desc&per_page=50`), repo);
}

/** Un issue con su descripción. `issue_not_found` si no existe, es un PR o el token no lo ve. */
export async function readIssue(token: string, repo: string, n: number): Promise<GhIssue> {
  if (!isRepoName(repo) || !Number.isInteger(n) || n < 1) throw new CrewError('gh_issue_not_found', 404);
  let raw: unknown;
  if (isFake(token)) raw = fakeIssues(repo).find((i) => (i as { number: number }).number === n);
  else {
    try {
      raw = await gh(token, `/repos/${repo}/issues/${n}`);
    } catch (err) {
      if (err instanceof CrewError && err.code === 'repo_not_found') throw new CrewError('gh_issue_not_found', 404);
      throw err;
    }
  }
  const issue = parseGhIssue(raw, repo);
  if (!issue) throw new CrewError('gh_issue_not_found', 404);
  return issue;
}

export interface PullInput {
  repo: string;
  baseBranch: string;
  baseSha: string;
  branch: string;
  title: string;
  body: string;
  files: ChangedFile[];
  draft: boolean;
}

/** Sube los archivos como blobs y arma un árbol sobre el del commit base (los cambios de la tarea, todos juntos). */
async function treeWithChanges(token: string, repo: string, baseSha: string, files: ChangedFile[]): Promise<string> {
  const base = `/repos/${repo}`;
  const tree: Array<{ path: string; mode: string; type: 'blob'; sha: string | null }> = [];
  // De a pocos en paralelo: GitHub limita los pedidos concurrentes que escriben.
  for (let i = 0; i < files.length; i += 5) {
    const chunk = files.slice(i, i + 5);
    const shas = await Promise.all(
      chunk.map((f) => (f.status === 'deleted' ? Promise.resolve(null) : gh<{ sha: string }>(token, `${base}/git/blobs`, { method: 'POST', body: { content: f.content, encoding: 'base64' } }).then((b) => b.sha))),
    );
    chunk.forEach((f, j) => tree.push({ path: f.path, mode: f.mode, type: 'blob', sha: shas[j] }));
  }
  const newTree = await gh<{ sha: string }>(token, `${base}/git/trees`, { method: 'POST', body: { base_tree: baseSha, tree } });
  return newTree.sha;
}

/** Crea el commit con los cambios sobre el commit base, la rama y el pull request. */
export async function openPullRequest(token: string, input: PullInput): Promise<{ url: string; number: number; sha: string }> {
  if (!input.files.length) throw new CrewError('no_changes', 400);
  if (isFake(token)) return { url: `https://github.com/${input.repo}/pull/101`, number: 101, sha: 'a'.repeat(40) };
  const base = `/repos/${input.repo}`;
  const tree = await treeWithChanges(token, input.repo, input.baseSha, input.files);
  const commit = await gh<{ sha: string }>(token, `${base}/git/commits`, { method: 'POST', body: { message: input.title, tree, parents: [input.baseSha] } });
  try {
    await gh(token, `${base}/git/refs`, { method: 'POST', body: { ref: `refs/heads/${input.branch}`, sha: commit.sha } });
  } catch (err) {
    // La rama de la tarea ya existe (un PR anterior que se cerró): se mueve al commit nuevo. Solo ramas crew/.
    if (!(err instanceof CrewError) || err.code !== 'github_rejected' || !input.branch.startsWith('crew/')) throw err;
    await gh(token, `${base}/git/refs/heads/${input.branch}`, { method: 'PATCH', body: { sha: commit.sha, force: true } });
  }
  const pr = await gh<{ html_url: string; number: number }>(token, `${base}/pulls`, {
    method: 'POST',
    body: { title: input.title, head: input.branch, base: input.baseBranch, body: input.body, draft: input.draft },
  });
  return { url: pr.html_url, number: pr.number, sha: commit.sha };
}

export interface PushInput {
  repo: string;
  baseSha: string;
  branch: string;
  /** El commit que subimos la última vez. Si la rama ya no está ahí (alguien empujó a mano), no se pisa. */
  parentSha: string;
  message: string;
  files: ChangedFile[];
}

/**
 * Sube los cambios de un seguimiento a la rama de un PR abierto: un commit nuevo encima del último que subió Crew,
 * con el árbol completo de la tarea (commit base + todos los cambios). Nunca fuerza: si la rama se movió, falla con
 * `branch_moved` y la rama queda como estaba.
 */
export async function pushToBranch(token: string, input: PushInput): Promise<{ sha: string }> {
  if (!input.files.length) throw new CrewError('no_changes', 400);
  if (!/^[0-9a-f]{40}$/.test(input.parentSha) || !input.branch.startsWith('crew/')) throw new CrewError('branch_moved', 409);
  if (isFake(token)) return { sha: (input.parentSha === 'a'.repeat(40) ? 'b' : 'a').repeat(40) };
  const base = `/repos/${input.repo}`;
  const ref = await gh<{ object?: { sha?: string } }>(token, `${base}/git/ref/heads/${input.branch}`).catch((err) => {
    if (err instanceof CrewError && err.code === 'repo_not_found') throw new CrewError('branch_moved', 409);
    throw err;
  });
  if (ref.object?.sha !== input.parentSha) throw new CrewError('branch_moved', 409);
  const tree = await treeWithChanges(token, input.repo, input.baseSha, input.files);
  const commit = await gh<{ sha: string }>(token, `${base}/git/commits`, { method: 'POST', body: { message: input.message, tree, parents: [input.parentSha] } });
  try {
    await gh(token, `${base}/git/refs/heads/${input.branch}`, { method: 'PATCH', body: { sha: commit.sha, force: false } });
  } catch (err) {
    // 422: no es un avance directo (alguien empujó entre la lectura y ahora).
    if (err instanceof CrewError && err.code === 'github_rejected') throw new CrewError('branch_moved', 409);
    throw err;
  }
  return { sha: commit.sha };
}

/** Hasta qué tamaño se lee un archivo del commit base para mostrar sus líneas sin cambios en el diff. */
export const BASE_FILE_MAX = 1_000_000;

/** El README de la rama base del corredor de prueba: las 3 líneas del diff de mentira y, más abajo, otras sin cambios. */
const FAKE_BASE_README = ['# Project', '', 'A small example project.', '', '## License', '', 'MIT.', ''].join('\n');

/**
 * El texto de un archivo tal como está en el commit `sha` (solo lectura, Contents). null si no está, es binario o pasa
 * de BASE_FILE_MAX. Lo usa el diff de una tarea para las líneas que no cambiaron (lib/crew/diff-context).
 */
export async function readFileAt(token: string, repo: string, sha: string, path: string): Promise<string | null> {
  if (!isRepoName(repo) || !/^[0-9a-f]{40}$/.test(sha)) return null;
  if (isFake(token)) return path === 'README.md' ? FAKE_BASE_README : null;
  const url = `${API}/repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${sha}`;
  const res = await fetch(url, {
    headers: { ...headers(token), accept: 'application/vnd.github.raw+json' },
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  if (res.status === 401) throw new CrewError('github_unauthorized', 400);
  if (res.status === 403 || res.status === 429) {
    throw new CrewError(res.headers.get('x-ratelimit-remaining') === '0' || res.status === 429 ? 'github_rate_limited' : 'github_no_read', 400);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new CrewError('github_error', 502);
  if (Number(res.headers.get('content-length') ?? 0) > BASE_FILE_MAX) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > BASE_FILE_MAX || buf.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return null;
  }
}
