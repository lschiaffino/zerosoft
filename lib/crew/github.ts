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
import { CrewError, isRepoName, type ChangedFile } from './types';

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

/** Crea el commit con los cambios sobre el commit base, la rama y el pull request. */
export async function openPullRequest(token: string, input: PullInput): Promise<{ url: string; number: number }> {
  if (!input.files.length) throw new CrewError('no_changes', 400);
  if (isFake(token)) return { url: `https://github.com/${input.repo}/pull/101`, number: 101 };
  const base = `/repos/${input.repo}`;
  const tree: Array<{ path: string; mode: string; type: 'blob'; sha: string | null }> = [];
  // De a pocos en paralelo: GitHub limita los pedidos concurrentes que escriben.
  for (let i = 0; i < input.files.length; i += 5) {
    const chunk = input.files.slice(i, i + 5);
    const shas = await Promise.all(
      chunk.map((f) => (f.status === 'deleted' ? Promise.resolve(null) : gh<{ sha: string }>(token, `${base}/git/blobs`, { method: 'POST', body: { content: f.content, encoding: 'base64' } }).then((b) => b.sha))),
    );
    chunk.forEach((f, j) => tree.push({ path: f.path, mode: f.mode, type: 'blob', sha: shas[j] }));
  }
  const newTree = await gh<{ sha: string }>(token, `${base}/git/trees`, { method: 'POST', body: { base_tree: input.baseSha, tree } });
  const commit = await gh<{ sha: string }>(token, `${base}/git/commits`, { method: 'POST', body: { message: input.title, tree: newTree.sha, parents: [input.baseSha] } });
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
  return { url: pr.html_url, number: pr.number };
}
