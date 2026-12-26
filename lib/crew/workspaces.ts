/**
 * Crew: workspaces (base de datos y orquestación). Server-only.
 *
 * Un workspace es, como en Orca, un repo en su propia rama donde la persona ve y maneja agentes en terminales
 * interactivas. Acá cada workspace es una VM persistente de Vercel Sandbox (lib/crew/runner.ts): se detiene sola si
 * nadie la usa y vuelve con sus archivos.
 *
 * Permisos: un workspace es solo de quien lo creó (workspace + persona). Nadie más lo ve, ni dueños ni admins: tiene
 * una terminal con la rama y la clave del modelo de la persona adentro.
 *
 * Base: se escribe al crear, cuando la VM queda lista o falla, al renombrar, al abrir o actualizar el PR, al archivar,
 * al reabrir y al borrar. Nada por tecla ni por tick: lo que pasa en las terminales no toca la base.
 */
import { randomUUID } from 'crypto';
import { getDb } from '../db';
import { open } from '../secret-box';
import { githubConnections, repoIssuePrefill, reposOf, repoSetup, type ConnRow } from './core';
import { branchExists, openPullRequest, pushToBranch, repoInfo } from './github';
import { workspaceModelKeys } from './keys';
import { readPrFeedback } from './pr-feedback';
import { collectWorkspace, crewFake, deleteWorkspaceVm, knownSecrets, startWorkspaceVm, stopWorkspaceVm, workspaceFileList, workspaceFileRead, workspaceFileWrite, workspaceSessionList, workspaceSessionLog, workspacesReady } from './runner';
import { CHAT_LIMITS, parseAgentSession, type ChatMessage, type ChatSession } from './chat';
import type { RepoFile } from './files';
import {
  CrewError,
  LIMITS,
  WS_AGENTS,
  WS_LIMITS,
  WS_STATUSES,
  clip,
  cleanNotes,
  defaultWorkspaceName,
  feedbackPrompt,
  followUpPrompt,
  isBranchName,
  isRepoName,
  prBodyFor,
  redact,
  workspaceBranch,
  type DiffNote,
  type PrFeedback,
  type WorkspaceDto,
  type WsAgent,
  type WsStatus,
} from './types';
import type { CrewActor } from './core';

const db = () => getDb();
const nowIso = () => new Date().toISOString();
const CLAIM_STALE_MS = 5 * 60_000;

export interface WorkspaceRow {
  id: string;
  workspace_id: string;
  person_id: string;
  connection_id: string;
  repo: string;
  name: string;
  base_branch: string;
  base_sha: string;
  branch: string;
  agent: string;
  status: string;
  error: string;
  sandbox_name: string;
  track_issue_id: string;
  gh_issue: number | null;
  seed_prompt: string;
  pr_url: string;
  pr_number: number | null;
  pr_sha: string;
  claimed_at: string | null;
  ready_at: string | null;
  created_at: string;
  updated_at: string;
}

function agentOf(v: string): WsAgent {
  return (WS_AGENTS as readonly string[]).includes(v) ? (v as WsAgent) : 'shell';
}

function statusOf(v: string): WsStatus {
  return (WS_STATUSES as readonly string[]).includes(v) ? (v as WsStatus) : 'failed';
}

export function workspaceDto(r: WorkspaceRow): WorkspaceDto {
  return {
    id: r.id,
    repo: r.repo,
    name: r.name,
    branch: r.branch,
    baseBranch: r.base_branch,
    agent: agentOf(r.agent),
    status: statusOf(r.status),
    error: r.error,
    prUrl: r.pr_url,
    prNumber: r.pr_number == null ? null : Number(r.pr_number),
    trackIssueId: r.track_issue_id ?? '',
    ghIssue: r.gh_issue == null || !(Number(r.gh_issue) > 0) ? null : Number(r.gh_issue),
    seedPrompt: r.seed_prompt ?? '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listWorkspaces(actor: CrewActor): Promise<WorkspaceDto[]> {
  const rows = (await db()
    .prepare('SELECT * FROM crew_workspaces WHERE workspace_id = ? AND person_id = ? ORDER BY created_at DESC LIMIT 200')
    .all(actor.ws, actor.person)) as WorkspaceRow[];
  return rows.map(workspaceDto);
}

/** La fila si es de quien pide; 404 en cualquier otro caso (no se distingue de una que no existe). */
export async function ownWorkspace(actor: CrewActor, id: string): Promise<WorkspaceRow> {
  if (typeof id !== 'string' || !id || id.length > 64) throw new CrewError('not_found', 404);
  const row = (await db().prepare('SELECT * FROM crew_workspaces WHERE id = ? AND workspace_id = ? AND person_id = ?').get(id, actor.ws, actor.person)) as
    | WorkspaceRow
    | undefined;
  if (!row) throw new CrewError('not_found', 404);
  return row;
}

/** Para las terminales: solo la dueña y solo con la VM lista. */
export async function workspaceForTerminal(actor: CrewActor, id: string): Promise<WorkspaceRow> {
  const row = await ownWorkspace(actor, id);
  if (row.status !== 'ready') throw new CrewError('not_ready', 409);
  return row;
}

export async function searchWorkspaces(actor: CrewActor, q: string): Promise<Array<{ id: string; label: string; meta: string; href: string }>> {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  return (await listWorkspaces(actor))
    .filter((w) => w.status !== 'archived' && `${w.name} ${w.repo} ${w.branch}`.toLowerCase().includes(needle))
    .slice(0, 8)
    .map((w) => ({ id: w.id, label: w.name, meta: `${w.repo} · ${w.branch}`, href: `/app/crew?w=${w.id}` }));
}

async function liveCount(actor: CrewActor): Promise<number> {
  const r = (await db()
    .prepare("SELECT COUNT(*) AS n FROM crew_workspaces WHERE workspace_id = ? AND person_id = ? AND status IN ('creating', 'ready')")
    .get(actor.ws, actor.person)) as { n: number };
  return Number(r.n) || 0;
}

export interface CreateWorkspaceInput {
  repo: string;
  baseBranch?: string;
  name?: string;
  agent?: WsAgent;
  trackIssueId?: string;
  /** El pedido armado desde el issue de Track (lo arma la ruta, que ve si quien crea puede ver el issue). */
  trackPrompt?: string;
  /** Título del issue de Track: el nombre si no se escribió otro. */
  trackTitle?: string;
  /** Número de un issue de GitHub del repo: se vuelve a leer con tu token (que exista y lo veas). */
  ghIssue?: number;
}

export async function createWorkspace(actor: CrewActor, input: CreateWorkspaceInput): Promise<WorkspaceDto> {
  if (!workspacesReady()) throw new CrewError('runner_not_configured', 503);
  if (!isRepoName(input.repo)) throw new CrewError('repo_not_found', 400);
  const agent = input.agent ?? 'claude-code';
  if (!(WS_AGENTS as readonly string[]).includes(agent)) throw new CrewError('agent_not_available', 400);
  const conns = await githubConnections(actor.ws, actor.person);
  const conn = conns.find((c) => reposOf(c).some((r) => r.toLowerCase() === input.repo.toLowerCase()));
  if (!conn) throw new CrewError('repo_not_connected', 400);
  if ((await liveCount(actor)) >= (crewFake() ? 500 : WS_LIMITS.livePerPerson)) throw new CrewError('too_many_active', 429);
  const token = open(conn.token);
  const info = await repoInfo(token, input.repo);
  const baseBranch = (input.baseBranch ?? '').trim() || info.defaultBranch;
  if (!isBranchName(baseBranch)) throw new CrewError('invalid_branch', 400);
  if (!(await branchExists(token, input.repo, baseBranch))) throw new CrewError('branch_not_found', 400);
  // Desde un issue de GitHub: se lee de nuevo (que exista en este repo y el token lo vea); da el nombre y el pedido.
  const gh = input.ghIssue ? await repoIssuePrefill(actor, input.repo, input.ghIssue) : null;
  const id = randomUUID();
  const typed = clip((input.name ?? '').replace(/\s+/g, ' ').trim(), WS_LIMITS.name);
  const name = typed || clip(gh?.title ?? input.trackTitle ?? '', WS_LIMITS.name) || defaultWorkspaceName(input.repo, id);
  // Con terminal sola no hay agente al que mandarle el issue.
  const seed = agent === 'shell' ? '' : clip(gh?.prompt ?? input.trackPrompt ?? '', WS_LIMITS.input);
  const ts = nowIso();
  await db()
    .prepare(
      `INSERT INTO crew_workspaces (id, workspace_id, person_id, connection_id, repo, name, base_branch, branch, agent, status, track_issue_id, gh_issue, seed_prompt, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'creating', ?, ?, ?, ?, ?)`,
    )
    .run(id, actor.ws, actor.person, conn.id, input.repo, name, baseBranch, workspaceBranch(name, id), agent, input.trackIssueId ?? '', gh?.number ?? null, seed, ts, ts);
  return workspaceDto(await ownWorkspace(actor, id));
}

/**
 * Arma la VM de un workspace que se está creando. Compare-and-set sobre claimed_at: el after() del pedido y el cron
 * no la arman dos veces. Dos escrituras: la toma y el resultado (lista o falló).
 */
export async function startWorkspace(id: string): Promise<void> {
  const ts = nowIso();
  const stale = new Date(Date.now() - CLAIM_STALE_MS).toISOString();
  const claimed = await db()
    .prepare("UPDATE crew_workspaces SET claimed_at = ? WHERE id = ? AND status = 'creating' AND (claimed_at IS NULL OR claimed_at < ?)")
    .run(ts, id, stale);
  if (!claimed.changes) return;
  const row = (await db().prepare('SELECT * FROM crew_workspaces WHERE id = ?').get(id)) as WorkspaceRow | undefined;
  if (!row) return;
  let token = '';
  let keys: Awaited<ReturnType<typeof workspaceModelKeys>> = {};
  try {
    keys = await workspaceModelKeys(row.workspace_id);
    const conn = (await db()
      .prepare("SELECT id, account, token, config FROM fleet_connections WHERE id = ? AND workspace_id = ? AND person_id = ? AND kind = 'github'")
      .get(row.connection_id, row.workspace_id, row.person_id)) as ConnRow | undefined;
    if (!conn || !reposOf(conn).some((r) => r.toLowerCase() === row.repo.toLowerCase())) throw new CrewError('repo_not_connected', 400);
    token = open(conn.token);
    const setup = await repoSetup(row.workspace_id, row.repo);
    const vm = await startWorkspaceVm({ id: row.id, repo: row.repo, baseBranch: row.base_branch, branch: row.branch, agent: agentOf(row.agent), setup, seed: row.seed_prompt ?? '' }, token, keys);
    const done = nowIso();
    const up = await db()
      .prepare(
        // El pedido del issue ya quedó en la VM (lo toma el agente al arrancar): se vacía en la misma escritura.
        "UPDATE crew_workspaces SET status = 'ready', sandbox_name = ?, base_sha = ?, error = '', seed_prompt = '', claimed_at = NULL, ready_at = ?, updated_at = ? WHERE id = ? AND status = 'creating'",
      )
      .run(vm.sandboxName, vm.baseSha, done, done, id);
    // La borraron mientras se armaba: la VM no queda huérfana.
    if (!up.changes) await deleteWorkspaceVm(vm.sandboxName);
  } catch (err) {
    const code = err instanceof CrewError ? err.code : 'sandbox_error';
    if (!(err instanceof CrewError)) console.error('[crew] workspace', redact(String(err), knownSecrets([token], keys)));
    const done = nowIso();
    await db()
      .prepare("UPDATE crew_workspaces SET status = 'failed', error = ?, claimed_at = NULL, updated_at = ? WHERE id = ? AND status = 'creating'")
      .run(code, done, id);
  }
}

/** Cron: retoma los workspaces que se quedaron creando (el after() del pedido no llegó o se cortó). */
export async function tickWorkspaces(opts: { limit?: number; deadline?: number } = {}): Promise<number> {
  const stale = new Date(Date.now() - CLAIM_STALE_MS).toISOString();
  const before = new Date(Date.now() - 20_000).toISOString();
  const rows = (await db()
    .prepare("SELECT id FROM crew_workspaces WHERE status = 'creating' AND created_at < ? AND (claimed_at IS NULL OR claimed_at < ?) ORDER BY created_at LIMIT ?")
    .all(before, stale, opts.limit ?? 5)) as Array<{ id: string }>;
  let n = 0;
  for (const r of rows) {
    if (opts.deadline && Date.now() > opts.deadline) break;
    await startWorkspace(r.id).catch(() => null);
    n += 1;
  }
  return n;
}

export async function updateWorkspace(actor: CrewActor, id: string, input: { name?: string; archived?: boolean; seedSent?: boolean }): Promise<WorkspaceDto> {
  const row = await ownWorkspace(actor, id);
  // El pedido del issue ya se mandó al agente (o se descartó): se vacía una vez.
  if (input.seedSent && row.seed_prompt) {
    await db().prepare("UPDATE crew_workspaces SET seed_prompt = '', updated_at = ? WHERE id = ? AND workspace_id = ? AND person_id = ?").run(nowIso(), id, actor.ws, actor.person);
  }
  const name = input.name !== undefined ? clip(input.name.replace(/\s+/g, ' ').trim(), WS_LIMITS.name) || row.name : row.name;
  let status = row.status;
  if (input.archived === true && row.status === 'ready') {
    await stopWorkspaceVm(row.sandbox_name);
    if (crewFake()) (await import('./term-fake')).fakeDrop(row.id);
    status = 'archived';
  }
  // Reabrir: la VM persistente vuelve sola con sus archivos la próxima vez que se usa.
  if (input.archived === false && row.status === 'archived') status = 'ready';
  if (name !== row.name || status !== row.status) {
    await db()
      .prepare('UPDATE crew_workspaces SET name = ?, status = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND person_id = ?')
      .run(name, status, nowIso(), id, actor.ws, actor.person);
  }
  return workspaceDto(await ownWorkspace(actor, id));
}

export async function deleteWorkspace(actor: CrewActor, id: string): Promise<void> {
  const row = await ownWorkspace(actor, id);
  await db().prepare('DELETE FROM crew_workspaces WHERE id = ? AND workspace_id = ? AND person_id = ?').run(id, actor.ws, actor.person);
  await deleteWorkspaceVm(row.sandbox_name);
  if (crewFake()) (await import('./term-fake')).fakeDrop(row.id);
}

/** Una persona sale del workspace: sus workspaces (y sus VMs) se van con ella. */
export async function removePersonWorkspaces(ws: string, person: string): Promise<void> {
  const rows = (await db().prepare('SELECT sandbox_name FROM crew_workspaces WHERE workspace_id = ? AND person_id = ?').all(ws, person)) as Array<{ sandbox_name: string }>;
  for (const r of rows) await deleteWorkspaceVm(r.sandbox_name);
  await db().prepare('DELETE FROM crew_workspaces WHERE workspace_id = ? AND person_id = ?').run(ws, person);
}

// ---------- Revisión y PR ----------

/** El diff del workspace contra su commit base, leído de la VM en el momento. Nada se guarda. */
export async function workspaceDiff(actor: CrewActor, id: string): Promise<{ patch: string; truncated: boolean; files: Array<{ path: string; status: string }> }> {
  const row = await workspaceForTerminal(actor, id);
  const keys = await workspaceModelKeys(actor.ws).catch(() => ({}));
  const r = await collectWorkspace({ id: row.id, sandboxName: row.sandbox_name, baseSha: row.base_sha }, keys);
  return { patch: r.patch, truncated: r.truncated, files: r.files.map((f) => ({ path: f.path, status: f.status })) };
}

/** La conversación del agente del workspace, leída de su sesión en la VM al mirarla (sin escrituras). */
export async function workspaceChat(actor: CrewActor, id: string, session = ''): Promise<ChatMessage[]> {
  const row = await workspaceForTerminal(actor, id);
  const keys = await workspaceModelKeys(actor.ws).catch(() => ({}));
  const log = await workspaceSessionLog({ id: row.id, sandboxName: row.sandbox_name, agent: row.agent }, session);
  return parseAgentSession(log, knownSecrets([], keys));
}

/** La lista de archivos del repo de un workspace tuyo (pestaña Archivos). */
export async function workspaceFiles(actor: CrewActor, id: string): Promise<{ files: string[]; more: number }> {
  const row = await workspaceForTerminal(actor, id);
  return workspaceFileList({ id: row.id, sandboxName: row.sandbox_name });
}

/** Un archivo del repo de un workspace tuyo. */
export async function workspaceFile(actor: CrewActor, id: string, path: string): Promise<RepoFile> {
  const row = await workspaceForTerminal(actor, id);
  return workspaceFileRead({ id: row.id, sandboxName: row.sandbox_name }, path);
}

/** Guarda un archivo de texto del repo de un workspace tuyo (sin pisar lo que cambió el agente mientras tanto). */
export async function saveWorkspaceFile(actor: CrewActor, id: string, path: string, content: string, base: string): Promise<{ sha: string }> {
  const row = await workspaceForTerminal(actor, id);
  return workspaceFileWrite({ id: row.id, sandboxName: row.sandbox_name }, path, content, base);
}

/** Las sesiones guardadas del agente del workspace, para elegir cuál mirar o retomar. Los títulos con las claves tapadas. */
export async function workspaceChatSessions(actor: CrewActor, id: string): Promise<ChatSession[]> {
  const row = await workspaceForTerminal(actor, id);
  const keys = await workspaceModelKeys(actor.ws).catch(() => ({}));
  const secrets = knownSecrets([], keys);
  const list = await workspaceSessionList({ id: row.id, sandboxName: row.sandbox_name, agent: row.agent });
  return list.map((x) => ({ ...x, title: clip(redact(x.title.replace(/\s+/g, ' ').trim(), secrets), CHAT_LIMITS.title) }));
}

async function ownConnection(actor: CrewActor, row: WorkspaceRow): Promise<ConnRow> {
  const conn = (await db()
    .prepare("SELECT id, account, token, config FROM fleet_connections WHERE id = ? AND workspace_id = ? AND person_id = ? AND kind = 'github'")
    .get(row.connection_id, actor.ws, actor.person)) as ConnRow | undefined;
  if (!conn || !reposOf(conn).some((r) => r.toLowerCase() === row.repo.toLowerCase())) throw new CrewError('repo_not_connected', 400);
  return conn;
}

/**
 * Abre el PR con lo que hay en el workspace (o, si ya está abierto, sube lo nuevo como otro commit encima del último
 * que subió Crew, sin forzar). Los archivos salen de la VM y el commit lo arma el servidor con el token de la dueña:
 * el token nunca entra a la VM.
 */
export async function openWorkspacePr(actor: CrewActor, id: string, opts: { title?: string; draft?: boolean } = {}): Promise<WorkspaceDto> {
  const row = await workspaceForTerminal(actor, id);
  if (!/^[0-9a-f]{40}$/.test(row.base_sha)) throw new CrewError('no_changes', 400);
  const keys = await workspaceModelKeys(actor.ws).catch(() => ({}));
  const collected = await collectWorkspace({ id: row.id, sandboxName: row.sandbox_name, baseSha: row.base_sha }, keys);
  if (collected.skipped.length) throw new CrewError('changes_too_large', 400);
  if (!collected.files.length) throw new CrewError('no_changes', 400);
  const conn = await ownConnection(actor, row);
  const title = clip((opts.title ?? '').trim(), LIMITS.title) || row.name;
  if (row.pr_url) {
    const pushed = await pushToBranch(open(conn.token), { repo: row.repo, baseSha: row.base_sha, branch: row.branch, parentSha: row.pr_sha, message: title, files: collected.files });
    await db()
      .prepare('UPDATE crew_workspaces SET pr_sha = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND person_id = ? AND pr_sha = ?')
      .run(pushed.sha, nowIso(), id, actor.ws, actor.person, row.pr_sha);
    return workspaceDto(await ownWorkspace(actor, id));
  }
  const issue = row.track_issue_id
    ? ((await db().prepare('SELECT identifier FROM track_issues_live WHERE id = ?').get(row.track_issue_id)) as { identifier: string } | undefined)
    : undefined;
  const body = prBodyFor({ prompt: `Changes made in the Crew workspace "${row.name}".`, agent: row.agent, branch: row.branch, baseBranch: row.base_branch, closes: issue?.identifier, ghIssue: row.gh_issue == null ? null : Number(row.gh_issue) });
  const pr = await openPullRequest(open(conn.token), {
    repo: row.repo,
    baseBranch: row.base_branch,
    baseSha: row.base_sha,
    branch: row.branch,
    title,
    body,
    files: collected.files,
    draft: opts.draft === true,
  });
  await db()
    .prepare('UPDATE crew_workspaces SET pr_url = ?, pr_number = ?, pr_sha = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND person_id = ?')
    .run(pr.url, pr.number, pr.sha, nowIso(), id, actor.ws, actor.person);
  return workspaceDto(await ownWorkspace(actor, id));
}

/** Checks en rojo y comentarios del PR del workspace, leídos de GitHub con el token de la dueña. Solo lectura. */
export async function workspacePrFeedback(actor: CrewActor, id: string): Promise<PrFeedback> {
  const row = await ownWorkspace(actor, id);
  if (!row.pr_url || !row.pr_number) throw new CrewError('no_pr', 409);
  const token = open((await ownConnection(actor, row)).token);
  return readPrFeedback(token, row.repo, Number(row.pr_number), knownSecrets([token]));
}

/**
 * El texto para pegarle al agente con las notas del diff y lo elegido del PR. El navegador manda las notas y los ids
 * del PR; el texto del PR lo vuelve a leer el servidor de GitHub (no el que diga el navegador). Nada se guarda.
 */
export async function workspacePrompt(actor: CrewActor, id: string, input: { notes?: DiffNote[]; feedback?: string[] }): Promise<string> {
  await ownWorkspace(actor, id);
  let prompt = followUpPrompt('', cleanNotes(input.notes));
  if (prompt.length > LIMITS.prompt) throw new CrewError('notes_too_long', 400);
  const wanted = new Set(input.feedback ?? []);
  if (wanted.size) {
    const fb = await workspacePrFeedback(actor, id);
    const checks = fb.checks.filter((c) => wanted.has(c.id));
    const comments = fb.comments.filter((c) => wanted.has(c.id));
    if (!checks.length && !comments.length) throw new CrewError('feedback_gone', 409);
    const room = LIMITS.prompt - (prompt ? prompt.length + 2 : 0);
    const part = feedbackPrompt(checks, comments, room);
    if (part.length > room) throw new CrewError('feedback_too_long', 400);
    prompt = prompt ? `${prompt}\n\n${part}` : part;
  }
  if (!prompt) throw new CrewError('prompt_required', 400);
  return prompt;
}
