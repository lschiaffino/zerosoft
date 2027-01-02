/**
 * Crew: tareas de agentes de código (base de datos y orquestación). Server-only.
 *
 * Permisos:
 * - Una tarea es de quien la creó (workspace + persona). Solo esa persona la cancela, la comparte, la borra y abre su
 *   PR (con su propio token de GitHub).
 * - Compartida (`shared`), la ven en solo lectura las personas del mismo workspace que también tienen ese repo en una
 *   de sus cuentas de GitHub de Fleet. Sin acceso al repo, no la ven (ni en la lista ni por id ni en Cmd+K).
 * - Nadie más: ni dueños ni admins del workspace ven tareas privadas de otros.
 *
 * Base: se escribe al crear, al arrancar, al terminar (con el aviso a la dueña, lib/crew/notify.ts), al abrir el PR y
 * en las acciones de la persona. Nada por tick: el cron y el stream solo leen hasta que algo cambia, y cada cambio se
 * toma con un compare-and-set.
 */
import { createHash, randomUUID } from 'crypto';
import { getDb } from '../db';
import { open } from '../secret-box';
import { branchExists, listIssues, openPullRequest, pushToBranch, readFileAt, readIssue, repoFiles, repoInfo } from './github';
import { isRepoPath } from './files';
import { collectRun, crewFake, keySourceFor, knownSecrets, runStatus, runnerState, startRun, stopRun } from './runner';
import { workspaceModelKeys } from './keys';
import { assertBudget, recordUsage, taskCost } from './spend';
import { readPrFeedback } from './pr-feedback';
import { notifyTaskSettled } from './notify';
import { taskMatch, taskQuery } from './task-search';
import { lastRound, type LastRound, type StoredResult } from './last-round';
import { mergeParts, type MergeResult } from './merge3';
import { aiEnabled, aiGenerateObject, AiError } from '../ai';
import { z } from 'zod';
import {
  ACTIVE_STATUSES,
  CREW_AGENTS,
  CrewError,
  LIMITS,
  branchFor,
  clip,
  cleanFiles,
  cleanNotes,
  cleanCommitMessage,
  cleanPrDraft,
  cleanPrTitle,
  fakePrText,
  prTextInstructions,
  prTextPrompt,
  feedbackPrompt,
  ghIssueTaskPrompt,
  ghIssueTaskTitle,
  followUpPrompt,
  isActive,
  isBranchName,
  isRepoName,
  modelFor,
  parsePatch,
  parseTurns,
  prBodyFor,
  redact,
  tail,
  titleFromPrompt,
  type ChangedFile,
  type CrewAgent,
  type CrewStatus,
  type DiffNote,
  type GhIssueOption,
  type PrFeedback,
  type PrTextDraft,
  type KeySource,
  type RepoEnvDto,
  type RepoOption,
  type TaskCost,
  type TaskDto,
  type TaskGroupDto,
  type TurnDto,
  type PlanPart,
  PLAN,
  cleanPlan,
  fakePlan,
  groupPartPrompt,
  groupPrBody,
  type GroupPrDto,
  planInstructions,
  planPrompt,
} from './types';

export interface CrewActor {
  ws: string;
  person: string;
  email: string;
  name: string;
  /** Dueña o admin del workspace: edita los entornos de los repos. */
  admin?: boolean;
}

const db = () => getDb();
const nowIso = () => new Date().toISOString();

/** Una toma (claim) que no se liberó en este tiempo se da por perdida. */
const CLAIM_STALE_MS = 5 * 60_000;

interface TaskRow {
  id: string;
  workspace_id: string;
  person_id: string;
  connection_id: string;
  repo: string;
  base_branch: string;
  base_sha: string;
  branch: string;
  title: string;
  prompt: string;
  agent: string;
  model?: string;
  status: string;
  shared: number;
  sandbox_name: string;
  command_id: string;
  exit_code: number | null;
  error: string;
  files_changed: number;
  additions: number;
  deletions: number;
  log_tail: string;
  pr_url: string;
  pr_number: number | null;
  round: number;
  follow_up: string;
  turns?: string;
  pr_round: number;
  pr_sha: string;
  track_issue_id?: string;
  gh_issue?: number | null;
  group_id?: string;
  group_title?: string;
  group_part?: number;
  group_parts?: number;
  setup?: string;
  key_source?: string;
  archived_at?: string | null;
  claimed_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
  owner_name?: string | null;
  owner_email?: string | null;
}

const COLS = `t.id, t.workspace_id, t.person_id, t.connection_id, t.repo, t.base_branch, t.base_sha, t.branch, t.title, t.prompt, t.agent, t.model,
  t.status, t.shared, t.sandbox_name, t.command_id, t.exit_code, t.error, t.files_changed, t.additions, t.deletions, t.pr_url,
  t.pr_number, t.round, t.follow_up, t.pr_round, t.pr_sha, t.track_issue_id, t.gh_issue, t.group_id, t.group_title, t.group_part, t.group_parts, t.key_source, t.archived_at, t.claimed_at, t.started_at, t.finished_at, t.created_at, t.updated_at, u.name AS owner_name, u.email AS owner_email`;

export function agentOf(v: string): CrewAgent {
  return (CREW_AGENTS as readonly string[]).includes(v) ? (v as CrewAgent) : 'claude-code';
}

function statusOf(v: string): CrewStatus {
  return (['queued', 'starting', 'running', 'done', 'failed', 'canceled'] as const).find((s) => s === v) ?? 'failed';
}

export function taskDto(r: TaskRow, actor: Pick<CrewActor, 'person'>): TaskDto {
  return {
    id: r.id,
    repo: r.repo,
    baseBranch: r.base_branch,
    branch: r.branch,
    title: r.title,
    prompt: r.prompt,
    agent: agentOf(r.agent),
    model: modelFor(agentOf(r.agent), r.model),
    status: statusOf(r.status),
    shared: r.shared === 1,
    mine: r.person_id === actor.person,
    ownerName: r.owner_name || r.owner_email || '',
    error: r.error,
    filesChanged: Number(r.files_changed) || 0,
    additions: Number(r.additions) || 0,
    deletions: Number(r.deletions) || 0,
    prUrl: r.pr_url,
    prNumber: r.pr_number == null ? null : Number(r.pr_number),
    round: Number(r.round) || 0,
    currentPrompt: r.follow_up || r.prompt,
    prRound: Number(r.pr_round) || 0,
    trackIssueId: r.track_issue_id ?? '',
    ghIssue: r.gh_issue == null || !(Number(r.gh_issue) > 0) ? null : Number(r.gh_issue),
    group: r.group_id && Number(r.group_parts) > 0 ? { id: r.group_id, title: r.group_title ?? '', part: Number(r.group_part) || 0, parts: Number(r.group_parts) || 0 } : null,
    keySource: (r.key_source === 'workspace' || r.key_source === 'server' ? r.key_source : '') as KeySource,
    archivedAt: r.archived_at || null,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

// ---------- Repos (las cuentas de GitHub de Fleet) ----------

export interface ConnRow {
  id: string;
  account: string;
  token: string;
  config: string;
}

export async function githubConnections(ws: string, person: string): Promise<ConnRow[]> {
  return (await db()
    .prepare("SELECT id, account, token, config FROM fleet_connections WHERE workspace_id = ? AND person_id = ? AND kind = 'github' ORDER BY created_at")
    .all(ws, person)) as ConnRow[];
}

export function reposOf(c: Pick<ConnRow, 'config'>): string[] {
  try {
    const cfg = JSON.parse(c.config || '{}') as { repos?: unknown };
    return Array.isArray(cfg.repos) ? cfg.repos.filter(isRepoName) : [];
  } catch {
    return [];
  }
}

/** Repos elegidos en las cuentas de GitHub de la persona (Fleet › Ajustes), sin repetir. */
export async function listRepos(actor: CrewActor): Promise<{ repos: RepoOption[]; connections: number }> {
  const conns = await githubConnections(actor.ws, actor.person);
  const seen = new Set<string>();
  const repos: RepoOption[] = [];
  for (const c of conns) {
    for (const repo of reposOf(c)) {
      if (seen.has(repo.toLowerCase())) continue;
      seen.add(repo.toLowerCase());
      repos.push({ repo, connectionId: c.id, account: c.account });
    }
  }
  return { repos, connections: conns.length };
}

/** La cuenta de GitHub propia que tiene elegido el repo (solo repos de cuentas propias: el acceso sigue a Fleet). */
async function connectionFor(actor: CrewActor, repo: string): Promise<ConnRow> {
  if (!isRepoName(repo)) throw new CrewError('repo_not_found', 400);
  const conns = await githubConnections(actor.ws, actor.person);
  const conn = conns.find((c) => reposOf(c).some((r) => r.toLowerCase() === repo.toLowerCase()));
  if (!conn) throw new CrewError('repo_not_connected', 400);
  return conn;
}

/** Un token sin permiso de Issues devuelve 403: se avisa como eso, no como falta de escritura. */
function issueError(err: unknown): never {
  if (err instanceof CrewError && err.code === 'github_no_write') throw new CrewError('github_no_issues', 400);
  throw err;
}

/**
 * Issues de GitHub de un repo de tus cuentas, para arrancar una tarea desde uno: los abiertos más recientes o los que
 * coinciden con `q`. Lee con tu token y solo cuando lo pedís; no escribe nada.
 */
export async function repoIssues(actor: CrewActor, repo: string, q = ''): Promise<GhIssueOption[]> {
  const conn = await connectionFor(actor, repo);
  return listIssues(open(conn.token), repo, q).catch(issueError);
}

/** Un issue con lo que llena el diálogo: título y pedido (número, título, descripción y link). */
export async function repoIssuePrefill(actor: CrewActor, repo: string, n: number): Promise<{ number: number; url: string; title: string; prompt: string }> {
  const conn = await connectionFor(actor, repo);
  const issue = await readIssue(open(conn.token), repo, n).catch(issueError);
  return { number: issue.number, url: issue.url, title: ghIssueTaskTitle(issue), prompt: ghIssueTaskPrompt(issue) };
}

async function viewerRepos(actor: CrewActor): Promise<Set<string>> {
  const { repos } = await listRepos(actor);
  return new Set(repos.map((r) => r.repo.toLowerCase()));
}

// ---------- Entornos de los repos ----------

/** El comando de preparación del entorno de un repo en el workspace ('' si no tiene). */
export async function repoSetup(ws: string, repo: string): Promise<string> {
  const row = (await db().prepare('SELECT setup FROM crew_repo_envs WHERE workspace_id = ? AND repo_key = ?').get(ws, repo.toLowerCase())) as
    | { setup: string }
    | undefined;
  return row?.setup ?? '';
}

/**
 * Los entornos de los repos que ve la persona (los de sus cuentas de GitHub): el comando de preparación, quién lo
 * cambió y cuándo. Un repo sin entorno viene con setup ''. `canEdit`: dueñas y admins del workspace.
 */
export async function listRepoEnvs(actor: CrewActor): Promise<{ envs: RepoEnvDto[]; canEdit: boolean }> {
  const { repos } = await listRepos(actor);
  const rows = (await db()
    .prepare(
      `SELECT e.repo_key, e.setup, e.updated_at, u.name AS by_name, u.email AS by_email FROM crew_repo_envs e
       LEFT JOIN users u ON u.id = e.updated_by WHERE e.workspace_id = ?`,
    )
    .all(actor.ws)) as Array<{ repo_key: string; setup: string; updated_at: string; by_name: string | null; by_email: string | null }>;
  const byRepo = new Map(rows.map((r) => [r.repo_key, r]));
  const envs = repos.map(({ repo }) => {
    const r = byRepo.get(repo.toLowerCase());
    return { repo, setup: r?.setup ?? '', updatedAt: r?.updated_at ?? null, updatedBy: r ? r.by_name || r.by_email || '' : '' };
  });
  return { envs, canEdit: !!actor.admin };
}

/** Guarda (o borra, con '') el entorno de un repo. Solo dueñas y admins, y solo un repo que tienen en su cuenta. */
export async function saveRepoEnv(actor: CrewActor, repo: string, setupInput: string): Promise<RepoEnvDto> {
  if (!actor.admin) throw new CrewError('forbidden', 403);
  if (!isRepoName(repo)) throw new CrewError('repo_not_found', 400);
  const { repos } = await listRepos(actor);
  const found = repos.find((r) => r.repo.toLowerCase() === repo.toLowerCase());
  if (!found) throw new CrewError('repo_not_connected', 400);
  const setup = clip(setupInput.replace(/\r\n?/g, '\n').trim(), LIMITS.setup);
  const ts = nowIso();
  if (!setup) {
    await db().prepare('DELETE FROM crew_repo_envs WHERE workspace_id = ? AND repo_key = ?').run(actor.ws, found.repo.toLowerCase());
    return { repo: found.repo, setup: '', updatedAt: null, updatedBy: '' };
  }
  await db()
    .prepare(
      `INSERT INTO crew_repo_envs (workspace_id, repo_key, repo, setup, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (workspace_id, repo_key) DO UPDATE SET repo = excluded.repo, setup = excluded.setup, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    )
    .run(actor.ws, found.repo.toLowerCase(), found.repo, setup, actor.person, ts);
  return { repo: found.repo, setup, updatedAt: ts, updatedBy: actor.name };
}

// ---------- Lectura con permisos ----------

/** Tareas de la persona y las compartidas de su workspace con un repo que ella también ve. */
export async function listTasks(actor: CrewActor, opts: { trackIssueId?: string; groupId?: string } = {}): Promise<TaskDto[]> {
  // Con `trackIssueId`: solo las que salieron de ese issue (el panel Crew del issue en Track). Con `groupId`: las partes
  // de un pedido repartido por el coordinador, en orden.
  const byIssue = opts.trackIssueId ? ' AND t.track_issue_id = ?' : opts.groupId ? " AND t.group_id = ? AND t.group_id <> ''" : '';
  const order = opts.groupId ? 't.group_part ASC' : 't.created_at DESC';
  const rows = (await db()
    .prepare(
      `SELECT ${COLS} FROM crew_tasks t LEFT JOIN users u ON u.id = t.person_id
       WHERE t.workspace_id = ? AND (t.person_id = ? OR t.shared = 1)${byIssue}
       ORDER BY ${order} LIMIT 200`,
    )
    .all(actor.ws, actor.person, ...(opts.trackIssueId ? [opts.trackIssueId] : opts.groupId ? [opts.groupId] : []))) as TaskRow[];
  const needRepos = rows.some((r) => r.person_id !== actor.person);
  const repos = needRepos ? await viewerRepos(actor) : new Set<string>();
  return rows.filter((r) => r.person_id === actor.person || repos.has(r.repo.toLowerCase())).map((r) => taskDto(r, actor));
}

async function loadRow(ws: string, id: string): Promise<TaskRow | undefined> {
  return (await db().prepare(`SELECT ${COLS}, t.log_tail, t.turns, t.setup FROM crew_tasks t LEFT JOIN users u ON u.id = t.person_id WHERE t.id = ? AND t.workspace_id = ?`).get(id, ws)) as
    | TaskRow
    | undefined;
}

/** La fila si quien mira puede verla; con `own`, solo si es suya. 404 en cualquier otro caso (no se distingue). */
async function readable(actor: CrewActor, id: string, own = false): Promise<TaskRow> {
  if (typeof id !== 'string' || !id || id.length > 64) throw new CrewError('not_found', 404);
  const row = await loadRow(actor.ws, id);
  if (!row) throw new CrewError('not_found', 404);
  if (row.person_id === actor.person) return row;
  if (own || row.shared !== 1) throw new CrewError('not_found', 404);
  if (!(await viewerRepos(actor)).has(row.repo.toLowerCase())) throw new CrewError('not_found', 404);
  return row;
}

export async function getTask(actor: CrewActor, id: string): Promise<(TaskDto & { log: string; turns: TurnDto[]; cost: TaskCost }) | null> {
  try {
    const row = await readable(actor, id);
    // Lo que gastó cada ronda (las rondas anteriores están en orden: la i es la ronda i).
    const { rounds, ...cost } = await taskCost(actor.ws, row.id);
    const turns = parseTurns(row.turns).map((turn, i) => (rounds.has(i) ? { ...turn, costUsd: rounds.get(i) } : turn));
    const current = rounds.get(Number(row.round) || 0);
    return { ...taskDto(row, actor), log: row.log_tail ?? '', turns, cost: current === undefined ? cost : { ...cost, currentUsd: current } };
  } catch (err) {
    if (err instanceof CrewError && err.code === 'not_found') return null;
    throw err;
  }
}

/** Para el stream: la fila con lo que hace falta para leer la VM, si quien mira puede verla. */
export async function taskForStream(actor: CrewActor, id: string): Promise<TaskRow> {
  return readable(actor, id);
}

export async function getDiff(
  actor: CrewActor,
  id: string,
): Promise<{ patch: string; truncated: boolean; files: Array<{ path: string; status: string }>; lastRound: LastRound | null }> {
  const row = await readable(actor, id);
  const res = (await db()
    .prepare('SELECT patch, patch_truncated, files, prev_patch, prev_truncated, patch_round FROM crew_task_results WHERE task_id = ? AND workspace_id = ?')
    .get(row.id, actor.ws)) as (StoredResult & { files: string }) | undefined;
  if (!res) return { patch: '', truncated: false, files: [], lastRound: null };
  let files: Array<{ path: string; status: string }> = [];
  try {
    files = (JSON.parse(res.files) as ChangedFile[]).map((f) => ({ path: f.path, status: f.status }));
  } catch {
    files = [];
  }
  // Mientras corre una ronda, lo guardado es de la anterior: no hay "última ronda" que mostrar todavía.
  const last = isActive(row.status) ? null : lastRound(res, Number(row.round) || 0);
  return { patch: res.patch, truncated: res.patch_truncated === 1, files, lastRound: last };
}

/**
 * Un archivo del diff tal como estaba en el commit base (`path` es la ruta vieja si se renombró), para mostrar las
 * líneas sin cambios entre bloques. Solo quien creó la tarea, con su cuenta de GitHub, y solo archivos que están en el
 * diff. Nada se escribe: ni en la base ni en GitHub.
 */
export async function taskBaseFile(actor: CrewActor, id: string, path: string): Promise<{ path: string; text: string }> {
  const row = await readable(actor, id, true);
  if (!isRepoPath(path) || !/^[0-9a-f]{40}$/.test(row.base_sha)) throw new CrewError('not_found', 404);
  const res = (await db().prepare('SELECT patch FROM crew_task_results WHERE task_id = ? AND workspace_id = ?').get(row.id, actor.ws)) as { patch: string } | undefined;
  const inDiff = parsePatch(res?.patch ?? '').some((f) => !f.binary && f.status !== 'added' && (f.oldPath || f.path) === path);
  if (!inDiff) throw new CrewError('not_found', 404);
  const conn = await ownConnection(actor, row);
  const text = await readFileAt(open(conn.token), row.repo, row.base_sha, path);
  if (text === null) throw new CrewError('not_found', 404);
  return { path, text };
}

/** ⌘K: las tareas que ve la persona y coinciden (lib/crew/task-search), las que coinciden en el título primero. */
export async function searchTasks(actor: CrewActor, q: string): Promise<Array<{ id: string; label: string; meta: string; href: string }>> {
  const terms = taskQuery(q);
  if (!terms.length) return [];
  const tasks = await listTasks(actor);
  const hits = tasks.map((t) => ({ t, at: taskMatch(t, terms) })).filter((x) => x.at !== null);
  return [...hits.filter((x) => x.at === 'title'), ...hits.filter((x) => x.at === 'other')]
    .map((x) => x.t)
    .slice(0, 8)
    .map((t) => ({ id: t.id, label: t.title, meta: `${t.repo} · ${t.branch}`, href: `/app/crew/t/${t.id}` }));
}

/** Los archivos que dejó la última ronda (contra el commit base), ya validados. */
async function savedFiles(taskId: string, ws: string): Promise<ChangedFile[]> {
  const res = (await db().prepare('SELECT files FROM crew_task_results WHERE task_id = ? AND workspace_id = ?').get(taskId, ws)) as { files: string } | undefined;
  try {
    return cleanFiles(JSON.parse(res?.files ?? '[]')).files;
  } catch {
    return [];
  }
}

async function activeCount(actor: CrewActor): Promise<number> {
  const active = (await db()
    .prepare(`SELECT COUNT(*) AS n FROM crew_tasks WHERE workspace_id = ? AND person_id = ? AND status IN (${ACTIVE_STATUSES.map(() => '?').join(',')})`)
    .get(actor.ws, actor.person, ...ACTIVE_STATUSES)) as { n: number };
  return Number(active.n) || 0;
}

// ---------- Crear y arrancar ----------

/** Tareas a la vez por persona. El corredor de prueba (e2e) termina solo en segundos: el tope real es solo con VMs. */
function activeLimit(runner: { fake: boolean }): number {
  return runner.fake ? 50 : LIMITS.activePerPerson;
}

export interface CreateInput {
  repo: string;
  baseBranch?: string;
  prompt: string;
  title?: string;
  agent?: CrewAgent;
  /** El modelo (Claude Code) o el nivel de razonamiento (Codex); '' o sin dato = el del agente. */
  model?: string;
  /** Issue de Track del que sale la tarea; la ruta ya comprobó que la persona lo ve. */
  trackIssueId?: string;
  /** Número de un issue de GitHub del mismo repo: se comprueba con el token de la persona. Sin pedido, el pedido es el del issue. */
  ghIssue?: number;
  /** La parte de un pedido repartido por el coordinador (createTaskGroup). */
  group?: TaskGroupDto;
}

export async function createTask(actor: CrewActor, input: CreateInput): Promise<TaskDto> {
  const runner = runnerState(await workspaceModelKeys(actor.ws));
  if (!runner.ready) throw new CrewError('runner_not_configured', 503);
  const agent = input.agent ?? runner.agents[0];
  if (!runner.agents.includes(agent)) throw new CrewError('agent_not_available', 400);
  // Un modelo que no es de este agente es un error (no se cambia por otro sin avisar).
  const model = modelFor(agent, input.model);
  if (input.model && !model) throw new CrewError('model_not_available', 400);
  let prompt = clip(input.prompt.trim(), LIMITS.prompt);
  if (!prompt && !input.ghIssue) throw new CrewError('prompt_required', 400);
  if (!isRepoName(input.repo)) throw new CrewError('repo_not_found', 400);
  // Solo repos elegidos en una cuenta propia: el acceso sigue a la integración de GitHub.
  const conn = await connectionFor(actor, input.repo);
  // Con el tope del mes alcanzado no se crean tareas.
  await assertBudget(actor.ws);
  // El corredor de prueba (e2e) termina solo en segundos: el tope de tareas a la vez es el de producción solo con VMs.
  if ((await activeCount(actor)) >= activeLimit(runner)) throw new CrewError('too_many_active', 429);
  const token = open(conn.token);
  const info = await repoInfo(token, input.repo);
  // Desde un issue de GitHub: que exista en este repo y que el token lo vea; sin pedido, el pedido es el issue.
  const ghIssue = input.ghIssue ? await readIssue(token, input.repo, input.ghIssue).catch(issueError) : null;
  if (ghIssue && !prompt) prompt = ghIssueTaskPrompt(ghIssue);
  const baseBranch = (input.baseBranch ?? '').trim() || info.defaultBranch;
  if (!isBranchName(baseBranch)) throw new CrewError('invalid_branch', 400);
  if (!(await branchExists(token, input.repo, baseBranch))) throw new CrewError('branch_not_found', 400);
  const id = randomUUID();
  const title = clip((input.title ?? '').trim(), LIMITS.title) || (ghIssue ? ghIssueTaskTitle(ghIssue) : titleFromPrompt(prompt));
  const branch = branchFor(title, id);
  const ts = nowIso();
  await db()
    .prepare(
      `INSERT INTO crew_tasks (id, workspace_id, person_id, connection_id, repo, base_branch, branch, title, prompt, agent, model, status, track_issue_id, gh_issue,
         group_id, group_title, group_part, group_parts, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id, actor.ws, actor.person, conn.id, input.repo, baseBranch, branch, title, prompt, agent, model, input.trackIssueId ?? '', ghIssue?.number ?? null,
      input.group?.id ?? '', input.group ? clip(input.group.title, LIMITS.title) : '', input.group?.part ?? 0, input.group?.parts ?? 0, ts, ts,
    );
  const row = await loadRow(actor.ws, id);
  return taskDto(row!, actor);
}

/**
 * Toma una tarea en cola y arranca su VM. Compare-and-set: si otro ya la tomó (el after() del pedido y el cron), no
 * hace nada. Si la cancelaron mientras arrancaba, detiene la VM.
 */
export async function startTask(id: string): Promise<void> {
  const ts = nowIso();
  const stale = new Date(Date.now() - CLAIM_STALE_MS).toISOString();
  const claimed = await db()
    .prepare(
      `UPDATE crew_tasks SET status = 'starting', claimed_at = ?, updated_at = ?
       WHERE id = ? AND (status = 'queued' OR (status = 'starting' AND claimed_at < ?))`,
    )
    .run(ts, ts, id, stale);
  if (!claimed.changes) return;
  const row = (await db().prepare('SELECT * FROM crew_tasks WHERE id = ?').get(id)) as TaskRow | undefined;
  if (!row) return;
  let token = '';
  let keys: Awaited<ReturnType<typeof workspaceModelKeys>> = {};
  try {
    // La clave propia del workspace (si guardó una) se lee en cada arranque: un seguimiento usa la de ahora.
    keys = await workspaceModelKeys(row.workspace_id);
    const conn = (await db()
      .prepare("SELECT id, account, token, config FROM fleet_connections WHERE id = ? AND workspace_id = ? AND person_id = ? AND kind = 'github'")
      .get(row.connection_id, row.workspace_id, row.person_id)) as ConnRow | undefined;
    if (!conn || !reposOf(conn).some((r) => r.toLowerCase() === row.repo.toLowerCase())) throw new CrewError('repo_not_connected', 400);
    token = open(conn.token);
    // Un seguimiento arranca del mismo commit base con los archivos que dejó la ronda anterior y los pedidos previos.
    const followUp = Number(row.round) > 0;
    const restore = followUp ? await savedFiles(row.id, row.workspace_id) : [];
    const history = followUp ? parseTurns(row.turns).map((x) => x.prompt) : [];
    // El entorno del repo se lee en cada arranque (un seguimiento usa el de ahora) y queda en la tarea.
    const setup = await repoSetup(row.workspace_id, row.repo);
    // El tope del mes se mira de nuevo al arrancar (una tarea en cola pudo quedar atrás de otras que lo gastaron), y lo
    // que queda es el tope de esta ronda para Claude Code.
    const budgetUsd = await assertBudget(row.workspace_id);
    const handle = await startRun(
      {
        id: row.id,
        repo: row.repo,
        baseBranch: row.base_branch,
        baseSha: followUp ? row.base_sha : '',
        branch: row.branch,
        prompt: row.follow_up || row.prompt,
        agent: agentOf(row.agent),
        model: modelFor(agentOf(row.agent), row.model),
        round: Number(row.round) || 0,
        history,
        restore,
        setup,
        budgetUsd,
      },
      token,
      keys,
    );
    const done = nowIso();
    const up = await db()
      .prepare(
        `UPDATE crew_tasks SET status = 'running', sandbox_name = ?, command_id = ?, base_sha = ?, setup = ?, key_source = ?, started_at = ?, claimed_at = NULL, updated_at = ?
         WHERE id = ? AND status = 'starting'`,
      )
      .run(handle.sandboxName, handle.commandId, handle.baseSha, setup, keySourceFor(agentOf(row.agent), keys), done, done, id);
    if (!up.changes) await stopRun(handle);
  } catch (err) {
    const code = err instanceof CrewError ? err.code : 'sandbox_error';
    if (!(err instanceof CrewError)) console.error('[crew] start', redact(String(err), knownSecrets([token], keys)));
    const done = nowIso();
    const failed = await db()
      .prepare("UPDATE crew_tasks SET status = 'failed', error = ?, claimed_at = NULL, finished_at = ?, updated_at = ? WHERE id = ? AND status = 'starting'")
      .run(code, done, done, id);
    if (failed.changes) await notifyTaskSettled({ ...row, round: Number(row.round) || 0 }, 'failed');
  }
}

// ---------- Terminar ----------

/**
 * Mira la VM de una tarea que corre y, solo si terminó (o se pasó de tiempo), la cierra: guarda el resultado,
 * el estado y la cola de la salida, y detiene la VM. Devuelve si cambió algo.
 */
export async function settleTask(id: string): Promise<boolean> {
  const row = (await db().prepare('SELECT * FROM crew_tasks WHERE id = ?').get(id)) as TaskRow | undefined;
  if (!row || row.status !== 'running') return false;
  const prompt = row.follow_up || row.prompt;
  const round = Number(row.round) || 0;
  const startedAt = Date.parse(row.started_at ?? row.created_at);
  const overdue = Date.now() - startedAt > (LIMITS.runMinutes + 2) * 60_000;
  let status = { finished: false, exitCode: null as number | null, gone: false };
  try {
    status = await runStatus({ sandboxName: row.sandbox_name, commandId: row.command_id }, prompt, row.setup ?? '');
  } catch {
    if (!overdue) return false;
  }
  if (!status.finished && !overdue) return false;
  const ts = nowIso();
  const stale = new Date(Date.now() - CLAIM_STALE_MS).toISOString();
  const claim = await db()
    .prepare("UPDATE crew_tasks SET claimed_at = ? WHERE id = ? AND status = 'running' AND (claimed_at IS NULL OR claimed_at < ?)")
    .run(ts, id, stale);
  if (!claim.changes) return false;
  const keys = await workspaceModelKeys(row.workspace_id).catch(() => ({}));
  const keySource = (row.key_source === 'workspace' || row.key_source === 'server' ? row.key_source : '') as KeySource;
  const task = { branch: row.branch, prompt, round, setup: row.setup ?? '', keySource, keys, agent: agentOf(row.agent), model: modelFor(agentOf(row.agent), row.model), sandboxName: row.sandbox_name, commandId: row.command_id };
  const result = status.gone ? null : await collectRun(task).catch(() => null);
  // El gasto de la ronda cuenta para el tope del mes aunque la ronda haya fallado.
  if (result?.usage) await recordUsage(row, round, result.usage).catch((err) => console.error('[crew] usage', String(err)));
  const { files, dropped } = cleanFiles(result?.files);
  const incomplete = dropped > 0 || (result?.skipped.length ?? 0) > 0;
  const error = status.gone
    ? 'sandbox_gone'
    : !status.finished
      ? 'timeout'
      : status.exitCode === 90
        ? 'agent_install_failed'
        : status.exitCode === 91
          ? 'restore_failed'
          : status.exitCode === 92
          ? 'setup_failed'
          : status.exitCode !== 0
          ? 'agent_failed'
          : incomplete
            ? 'changes_too_large'
            : '';
  // Un PR con archivos de menos sería peor que ninguno: si algo no entró, la tarea falla (el diff se puede mirar igual).
  const final: CrewStatus = error ? 'failed' : 'done';
  // Lo que juntó la ronda reemplaza lo guardado aunque venga vacío (el agente deshizo todo): si no, el diff, el
  // seguimiento siguiente y el PR volverían a traer lo deshecho. Sin result.json no se sabe qué quedó y no se toca.
  // En la misma escritura queda el patch de antes de esta ronda (prev_*), para "Última ronda" en Cambios
  // (lib/crew/last-round). Solo si lo guardado es de una ronda anterior: cerrar dos veces la misma ronda no lo pisa.
  // Sin fila todavía, lo de antes era la rama base (patch vacío).
  if (result?.collected) {
    await db()
      .prepare(
        `INSERT INTO crew_task_results (task_id, workspace_id, patch, patch_truncated, files, created_at, prev_patch, prev_truncated, patch_round)
         VALUES (?, ?, ?, ?, ?, ?, '', 0, ?)
         ON CONFLICT (task_id) DO UPDATE SET
           prev_patch = CASE WHEN crew_task_results.patch_round IS NULL OR crew_task_results.patch_round < excluded.patch_round THEN crew_task_results.patch ELSE crew_task_results.prev_patch END,
           prev_truncated = CASE WHEN crew_task_results.patch_round IS NULL OR crew_task_results.patch_round < excluded.patch_round THEN crew_task_results.patch_truncated ELSE crew_task_results.prev_truncated END,
           patch = excluded.patch, patch_truncated = excluded.patch_truncated, files = excluded.files, patch_round = excluded.patch_round`,
      )
      .run(row.id, row.workspace_id, result.patch, result.truncated ? 1 : 0, JSON.stringify(files), ts, round);
  }
  // Sin resultado (la VM se fue o no llegó a juntar los cambios), quedan los números de la ronda anterior: sus cambios
  // siguen guardados.
  const keep = !result?.collected && round > 0;
  const closed = await db()
    .prepare(
      `UPDATE crew_tasks SET status = ?, error = ?, exit_code = ?, files_changed = ?, additions = ?, deletions = ?, log_tail = ?, finished_at = ?,
         claimed_at = NULL, updated_at = ? WHERE id = ? AND status = 'running'`,
    )
    .run(
      final,
      error,
      status.exitCode,
      keep ? row.files_changed : (result?.filesChanged ?? 0),
      keep ? row.additions : (result?.additions ?? 0),
      keep ? row.deletions : (result?.deletions ?? 0),
      result?.logTail ?? '',
      ts,
      ts,
      row.id,
    );
  // Una vez por ronda: solo quien hizo el cambio de estado avisa (si la cancelaron mientras tanto, no cambió nada).
  if (closed.changes) await notifyTaskSettled({ ...row, round }, final);
  await stopRun({ sandboxName: row.sandbox_name });
  return true;
}

/** Cron: arranca lo que quedó en cola (si el after() del pedido no llegó) y cierra lo que terminó. Solo lee si no hay cambios. */
export async function tickCrew(opts: { limit?: number; deadline?: number } = {}): Promise<{ started: number; settled: number }> {
  const limit = opts.limit ?? 20;
  const deadline = opts.deadline ?? Date.now() + 30_000;
  const queuedBefore = new Date(Date.now() - 20_000).toISOString();
  const stale = new Date(Date.now() - CLAIM_STALE_MS).toISOString();
  const rows = (await db()
    .prepare(
      `SELECT id, status FROM crew_tasks
       WHERE (status = 'queued' AND created_at < ?) OR (status = 'starting' AND claimed_at < ?) OR status = 'running'
       ORDER BY created_at LIMIT ?`,
    )
    .all(queuedBefore, stale, limit)) as Array<{ id: string; status: string }>;
  let started = 0;
  let settled = 0;
  for (const r of rows) {
    if (Date.now() > deadline) break;
    if (r.status === 'running') {
      if (await settleTask(r.id).catch(() => false)) settled += 1;
    } else {
      await startTask(r.id).catch(() => null);
      started += 1;
    }
  }
  return { started, settled };
}

// ---------- Acciones de la dueña ----------

export async function updateTask(actor: CrewActor, id: string, input: { title?: string; shared?: boolean }): Promise<TaskDto> {
  const row = await readable(actor, id, true);
  const title = input.title !== undefined ? clip(input.title.trim(), LIMITS.title) || row.title : row.title;
  const shared = input.shared !== undefined ? (input.shared ? 1 : 0) : row.shared;
  if (title !== row.title || shared !== row.shared) {
    await db()
      .prepare('UPDATE crew_tasks SET title = ?, shared = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND person_id = ?')
      .run(title, shared, nowIso(), id, actor.ws, actor.person);
  }
  return taskDto((await loadRow(actor.ws, id))!, actor);
}

/**
 * Un pedido de seguimiento sobre una tarea terminada: la misma rama, los mismos cambios y el mismo agente. La ronda
 * actual pasa a `turns` (pedido, estado y el final de su salida) y la tarea vuelve a la cola; startTask arranca una
 * VM nueva en el mismo commit base, le pone los archivos que dejó el agente y le pasa los pedidos anteriores.
 * Una escritura (compare-and-set sobre el estado y la ronda: dos clics no arrancan dos rondas).
 */
/** La cuenta de GitHub de Fleet con la que quien creó la tarea la abrió, si todavía tiene el repo. */
async function ownConnection(actor: CrewActor, row: TaskRow): Promise<ConnRow> {
  const conn = (await db()
    .prepare("SELECT id, account, token, config FROM fleet_connections WHERE id = ? AND workspace_id = ? AND person_id = ? AND kind = 'github'")
    .get(row.connection_id, actor.ws, actor.person)) as ConnRow | undefined;
  if (!conn || !reposOf(conn).some((r) => r.toLowerCase() === row.repo.toLowerCase())) throw new CrewError('repo_not_connected', 400);
  return conn;
}

/**
 * Los checks en rojo y los comentarios del PR de una tarea, leídos de GitHub con el token de quien la creó (solo ella).
 * Solo lectura: nada en la base ni en GitHub.
 */
export async function taskPrFeedback(actor: CrewActor, id: string): Promise<PrFeedback> {
  const row = await readable(actor, id, true);
  if (!row.pr_url || !row.pr_number) throw new CrewError('no_pr', 409);
  const conn = await ownConnection(actor, row);
  const token = open(conn.token);
  return readPrFeedback(token, row.repo, Number(row.pr_number), knownSecrets([token]));
}

export async function followUpTask(
  actor: CrewActor,
  id: string,
  input: { prompt: string; notes?: DiffNote[]; feedback?: string[]; model?: string },
): Promise<TaskDto & { log: string; turns: TurnDto[] }> {
  const row = await readable(actor, id, true);
  if (isActive(row.status)) throw new CrewError('still_running', 409);
  // Sin modelo, sigue con el de la ronda anterior; '' vuelve al del agente; otro que no es de este agente es un error.
  const agent = agentOf(row.agent);
  const previousModel = modelFor(agent, row.model);
  const model = input.model === undefined ? previousModel : modelFor(agent, input.model);
  if (input.model && !model) throw new CrewError('model_not_available', 400);
  const round = Number(row.round) || 0;
  if (round >= LIMITS.followUps) throw new CrewError('too_many_follow_ups', 409);
  // Las notas del diff van dentro del pedido; si no entran, se avisa en vez de cortar notas sin decir nada.
  let prompt = followUpPrompt(input.prompt, cleanNotes(input.notes));
  if (prompt.length > LIMITS.prompt) throw new CrewError('notes_too_long', 400);
  const wanted = new Set(input.feedback ?? []);
  if (!prompt && !wanted.size) throw new CrewError('prompt_required', 400);
  const runner = runnerState(await workspaceModelKeys(actor.ws));
  if (!runner.ready) throw new CrewError('runner_not_configured', 503);
  if (!runner.agents.includes(agentOf(row.agent))) throw new CrewError('agent_not_available', 400);
  if ((await activeCount(actor)) >= (runner.fake ? 50 : LIMITS.activePerPerson)) throw new CrewError('too_many_active', 429);
  await assertBudget(actor.ws);
  // Lo que eligió del PR: el navegador manda solo los ids y el servidor lo vuelve a leer de GitHub (el texto que
  // llega al agente es el de GitHub, no el que diga el navegador). Si ya no está (se resolvió, se borró), avisa.
  if (wanted.size) {
    const fb = await taskPrFeedback(actor, id);
    const checks = fb.checks.filter((c) => wanted.has(c.id));
    const comments = fb.comments.filter((c) => wanted.has(c.id));
    if (!checks.length && !comments.length) throw new CrewError('feedback_gone', 409);
    const room = LIMITS.prompt - (prompt ? prompt.length + 2 : 0);
    const part = feedbackPrompt(checks, comments, room);
    if (part.length > room) throw new CrewError('feedback_too_long', 400);
    prompt = prompt ? `${prompt}\n\n${part}` : part;
  }
  const turns: TurnDto[] = [
    ...parseTurns(row.turns),
    {
      prompt: row.follow_up || row.prompt,
      status: statusOf(row.status),
      error: row.error,
      log: tail(row.log_tail ?? '', LIMITS.turnLog),
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      ...(previousModel ? { model: previousModel } : {}),
    },
  ];
  const ts = nowIso();
  const up = await db()
    .prepare(
      `UPDATE crew_tasks SET status = 'queued', round = ?, follow_up = ?, turns = ?, model = ?, error = '', exit_code = NULL, log_tail = '',
         sandbox_name = '', command_id = '', claimed_at = NULL, started_at = NULL, finished_at = NULL, archived_at = NULL, updated_at = ?
       WHERE id = ? AND workspace_id = ? AND person_id = ? AND round = ? AND status IN ('done', 'failed', 'canceled')`,
    )
    .run(round + 1, prompt, JSON.stringify(turns), model, ts, id, actor.ws, actor.person, round);
  if (!up.changes) throw new CrewError('still_running', 409);
  const task = await getTask(actor, id);
  if (!task) throw new CrewError('not_found', 404);
  return task;
}

export async function cancelTask(actor: CrewActor, id: string): Promise<TaskDto> {
  const row = await readable(actor, id, true);
  if (!isActive(row.status)) throw new CrewError('not_running', 409);
  const ts = nowIso();
  await db()
    .prepare(
      `UPDATE crew_tasks SET status = 'canceled', error = '', claimed_at = NULL, finished_at = ?, updated_at = ?
       WHERE id = ? AND workspace_id = ? AND person_id = ? AND status IN ('queued', 'starting', 'running')`,
    )
    .run(ts, ts, id, actor.ws, actor.person);
  await stopRun({ sandboxName: row.sandbox_name });
  return taskDto((await loadRow(actor.ws, id))!, actor);
}

/**
 * Archivar o desarchivar (solo quien la creó). Archivada sale de la lista de todos los que la ven y queda en
 * Archivadas; una que corre no se archiva (primero se cancela o se espera). Un seguimiento la desarchiva.
 * Escribe solo si cambia.
 */
export async function archiveTask(actor: CrewActor, id: string, archived: boolean): Promise<TaskDto> {
  const row = await readable(actor, id, true);
  if (archived && isActive(row.status)) throw new CrewError('still_running', 409);
  if (archived !== Boolean(row.archived_at)) {
    const ts = nowIso();
    await db()
      .prepare(
        `UPDATE crew_tasks SET archived_at = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND person_id = ?${archived ? " AND status IN ('done', 'failed', 'canceled')" : ''}`,
      )
      .run(archived ? ts : null, ts, id, actor.ws, actor.person);
  }
  return taskDto((await loadRow(actor.ws, id))!, actor);
}

export async function deleteTask(actor: CrewActor, id: string): Promise<void> {
  const row = await readable(actor, id, true);
  if (isActive(row.status)) await stopRun({ sandboxName: row.sandbox_name });
  await db().prepare('DELETE FROM crew_task_results WHERE task_id = ? AND workspace_id = ?').run(id, actor.ws);
  await db().prepare('DELETE FROM crew_tasks WHERE id = ? AND workspace_id = ? AND person_id = ?').run(id, actor.ws, actor.person);
}

/**
 * Abre el pull request con los cambios de la tarea, con el token de la cuenta de GitHub de la dueña. Si ya está
 * abierto y un seguimiento dejó cambios nuevos, los sube como un commit más a la misma rama.
 */
export async function openTaskPr(actor: CrewActor, id: string, opts: { draft?: boolean; title?: string; body?: string; message?: string } = {}): Promise<TaskDto> {
  const row = await readable(actor, id, true);
  const round = Number(row.round) || 0;
  if (row.pr_url && round <= (Number(row.pr_round) || 0)) throw new CrewError('pr_exists', 409);
  if (row.status !== 'done') throw new CrewError('not_done', 409);
  if (!/^[0-9a-f]{40}$/.test(row.base_sha)) throw new CrewError('no_changes', 400);
  const files = await savedFiles(id, actor.ws);
  if (!files.length) throw new CrewError('no_changes', 400);
  const conn = await ownConnection(actor, row);
  // Desde un issue de Track: "Fixes <id>" para que la integración de GitHub de Track lo vincule y lo cierre al mergear.
  const issue = row.track_issue_id
    ? ((await db().prepare('SELECT identifier FROM track_issues_live WHERE id = ?').get(row.track_issue_id)) as { identifier: string } | undefined)
    : undefined;
  const body = prBodyFor({ prompt: row.prompt, agent: row.agent, branch: row.branch, baseBranch: row.base_branch, closes: issue?.identifier, ghIssue: row.gh_issue == null ? null : Number(row.gh_issue), text: opts.body });
  if (row.pr_url) {
    // Ya hay PR: los cambios de los seguimientos van como un commit nuevo en la misma rama.
    const pushed = await pushToBranch(open(conn.token), {
      repo: row.repo,
      baseSha: row.base_sha,
      branch: row.branch,
      parentSha: row.pr_sha,
      message: cleanCommitMessage(opts.message) || titleFromPrompt(row.follow_up || row.title),
      files,
    });
    await db()
      .prepare('UPDATE crew_tasks SET pr_round = ?, pr_sha = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND person_id = ? AND pr_sha = ?')
      .run(round, pushed.sha, nowIso(), id, actor.ws, actor.person, row.pr_sha);
    return taskDto((await loadRow(actor.ws, id))!, actor);
  }
  const pr = await openPullRequest(open(conn.token), {
    repo: row.repo,
    baseBranch: row.base_branch,
    baseSha: row.base_sha,
    branch: row.branch,
    title: cleanPrTitle(opts.title) || row.title,
    body,
    files,
    draft: opts.draft === true,
  });
  await db()
    .prepare('UPDATE crew_tasks SET pr_url = ?, pr_number = ?, pr_round = ?, pr_sha = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND person_id = ?')
    .run(pr.url, pr.number, round, pr.sha, nowIso(), id, actor.ws, actor.person);
  return taskDto((await loadRow(actor.ws, id))!, actor);
}

/** ¿Se puede redactar el PR con el modelo? Con la IA de la suite, o siempre con el corredor de prueba. */
export function prTextAvailable(): boolean {
  return crewFake() || aiEnabled();
}

const prTextSchema = z.object({ title: z.string(), body: z.string() });

/**
 * Redacta con el modelo el título y la descripción del PR (o, con el PR abierto y cambios nuevos, el mensaje del commit
 * que los sube) a partir del diff guardado y los pedidos. Solo la dueña. No escribe en la base ni en GitHub: lo
 * redactado vuelve al navegador para que la persona lo revise antes de abrir o subir. Lo consume la IA de la suite
 * (cuota y registro de uso del workspace, como el resto de las funciones de IA).
 */
export async function draftTaskPrText(actor: CrewActor, id: string): Promise<PrTextDraft> {
  const row = await readable(actor, id, true);
  const round = Number(row.round) || 0;
  if (row.pr_url && round <= (Number(row.pr_round) || 0)) throw new CrewError('pr_exists', 409);
  if (row.status !== 'done') throw new CrewError('not_done', 409);
  const res = (await db().prepare('SELECT patch, files FROM crew_task_results WHERE task_id = ? AND workspace_id = ?').get(id, actor.ws)) as
    | { patch: string; files: string }
    | undefined;
  let files: Array<{ path: string; status: string }> = [];
  try {
    files = (JSON.parse(res?.files ?? '[]') as ChangedFile[]).map((f) => ({ path: String(f.path), status: String(f.status) }));
  } catch {
    files = [];
  }
  if (!files.length) throw new CrewError('no_changes', 400);
  const kind = row.pr_url ? 'commit' : 'pr';
  const ctx = { kind, request: row.prompt, followUp: kind === 'commit' ? row.follow_up || '' : '', files, patch: res?.patch ?? '' } as const;
  if (crewFake()) return fakePrText(ctx);
  let raw: { title: string; body: string };
  try {
    const out = await aiGenerateObject({
      workspaceId: actor.ws,
      feature: 'crew_pr_text',
      instructions: prTextInstructions(kind),
      prompt: prTextPrompt(ctx),
      schema: prTextSchema,
      schemaName: kind === 'commit' ? 'commit_message' : 'pull_request',
      maxOutputTokens: 1200,
      timeoutMs: 45_000,
    });
    raw = out.object;
  } catch (err) {
    if (err instanceof AiError) {
      if (err.code === 'quota_exceeded') throw new CrewError('ai_quota', 402);
      if (err.code === 'rate_limited') throw new CrewError('rate_limited', 429);
      throw new CrewError('ai_disabled', 400);
    }
    throw new CrewError('draft_failed', 502);
  }
  // El diff guardado ya pasó por redact(); lo que redacta el modelo también, por si arma algo con forma de token.
  const draft = cleanPrDraft(kind, { title: redact(raw.title, []), body: redact(raw.body, []) });
  if (!draft) throw new CrewError('draft_failed', 502);
  return draft;
}

// ---------- Coordinador: repartir un pedido grande en tareas en paralelo ----------

const planSchema = z.object({ parts: z.array(z.object({ title: z.string(), prompt: z.string() })) });

/**
 * Propone cómo repartir un pedido grande en partes que corren en paralelo, cada una en su tarea y su rama. Lee la lista
 * de archivos del repo (con el token de la persona, solo rutas) para que el reparto nombre dónde va cada cosa. No
 * escribe en la base ni en GitHub: el reparto vuelve al navegador para revisarlo y editarlo. Lo consume la IA de la
 * suite (cuota y registro de uso del workspace). Con el corredor de prueba, reparte por las viñetas del pedido.
 */
export async function draftPlan(actor: CrewActor, input: { repo: string; baseBranch?: string; request: string }): Promise<PlanPart[]> {
  const request = clip(input.request.trim(), LIMITS.prompt);
  if (!request) throw new CrewError('prompt_required', 400);
  const conn = await connectionFor(actor, input.repo);
  if (crewFake()) return fakePlan(request);
  if (!aiEnabled()) throw new CrewError('ai_disabled', 400);
  const token = open(conn.token);
  const branch = (input.baseBranch ?? '').trim() || (await repoInfo(token, input.repo)).defaultBranch;
  if (!isBranchName(branch)) throw new CrewError('invalid_branch', 400);
  // Sin la lista de archivos se reparte igual, solo con el pedido.
  const files = await repoFiles(token, input.repo, branch).catch(() => [] as string[]);
  let raw: { parts: Array<{ title: string; prompt: string }> };
  try {
    const out = await aiGenerateObject({
      workspaceId: actor.ws,
      feature: 'crew_plan',
      instructions: planInstructions(),
      prompt: planPrompt(input.repo, request, files),
      schema: planSchema,
      schemaName: 'plan',
      maxOutputTokens: 4000,
      timeoutMs: 60_000,
    });
    raw = out.object;
  } catch (err) {
    if (err instanceof AiError) {
      if (err.code === 'quota_exceeded') throw new CrewError('ai_quota', 402);
      if (err.code === 'rate_limited') throw new CrewError('rate_limited', 429);
      throw new CrewError('ai_disabled', 400);
    }
    throw new CrewError('draft_failed', 502);
  }
  const parts = cleanPlan(raw.parts.map((p) => ({ title: redact(p.title, []), prompt: redact(p.prompt, []) })));
  if (!parts.length) throw new CrewError('draft_failed', 502);
  return parts;
}

export interface GroupInput {
  repo: string;
  baseBranch?: string;
  agent?: CrewAgent;
  model?: string;
  /** El pedido completo: cada parte lo lleva como contexto. */
  request: string;
  /** Las partes revisadas por la persona (de 2 a 6). */
  parts: PlanPart[];
}

/**
 * Crea una tarea por parte, todas con el mismo repo, rama base, agente y modelo, y las une en un grupo: cada una en su
 * rama y su VM, en paralelo, con su pedido y el contexto del resto. Mira antes que entren todas en el tope de tareas a
 * la vez, así no queda un grupo a medias por eso. Una escritura por tarea, como crear una a mano.
 */
export async function createTaskGroup(actor: CrewActor, input: GroupInput): Promise<TaskDto[]> {
  const parts = cleanPlan(input.parts);
  if (parts.length < PLAN.minParts) throw new CrewError('plan_too_small', 400);
  const request = clip(input.request.trim(), LIMITS.prompt);
  if (!request) throw new CrewError('prompt_required', 400);
  const runner = runnerState(await workspaceModelKeys(actor.ws));
  if ((await activeCount(actor)) + parts.length > activeLimit(runner)) throw new CrewError('too_many_active', 429);
  const group = { id: randomUUID(), title: titleFromPrompt(request), parts: parts.length };
  const tasks: TaskDto[] = [];
  for (let i = 0; i < parts.length; i++) {
    tasks.push(
      await createTask(actor, {
        repo: input.repo,
        baseBranch: input.baseBranch,
        agent: input.agent,
        model: input.model,
        title: parts[i].title,
        prompt: groupPartPrompt(request, parts, i),
        group: { ...group, part: i + 1 },
      }),
    );
  }
  return tasks;
}

// ---------- El PR que junta las partes de un grupo ----------

interface GroupRow {
  id: string;
  branch: string;
  pr_url: string;
  pr_number: number;
  pr_sha: string;
  merged_key: string;
  parts: string;
  updated_at: string;
}

function groupPrDto(r: GroupRow): GroupPrDto {
  let parts: number[] = [];
  try {
    parts = (JSON.parse(r.parts) as unknown[]).filter((n): n is number => Number.isInteger(n));
  } catch {
    parts = [];
  }
  return { url: r.pr_url, number: Number(r.pr_number), branch: r.branch, parts, updatedAt: r.updated_at };
}

async function loadGroupRow(actor: CrewActor, groupId: string): Promise<GroupRow | undefined> {
  return (await db()
    .prepare('SELECT id, branch, pr_url, pr_number, pr_sha, merged_key, parts, updated_at FROM crew_groups WHERE id = ? AND workspace_id = ? AND person_id = ?')
    .get(groupId, actor.ws, actor.person)) as GroupRow | undefined;
}

/** El PR que junta las partes, si quien mira es quien repartió el pedido y ya lo abrió. Solo lectura. */
export async function groupPr(actor: CrewActor, groupId: string): Promise<GroupPrDto | null> {
  if (!groupId || groupId.length > 64) return null;
  const row = await loadGroupRow(actor, groupId);
  return row ? groupPrDto(row) : null;
}

export type GroupPrResult = { ok: true; pr: GroupPrDto } | { ok: false; conflicts: MergeResult['conflicts'] };

/**
 * Junta en un solo PR los cambios de las partes terminadas de un pedido repartido, con el token de quien lo repartió
 * (solo ella): un merge de 3 vías por archivo contra el commit base (lib/crew/merge3). Si dos partes cambiaron las
 * mismas líneas, no abre nada y devuelve esos archivos. Con el PR ya abierto, sube lo nuevo de las partes como un
 * commit más, sin forzar la rama. Las partes siguen con su rama y su PR propio. Una escritura al abrir y una por
 * subida; `merged_key` evita subir un commit sin cambios.
 */
export async function openGroupPr(actor: CrewActor, groupId: string, opts: { title?: string; body?: string; draft?: boolean } = {}): Promise<GroupPrResult> {
  if (typeof groupId !== 'string' || !groupId || groupId.length > 64) throw new CrewError('not_found', 404);
  const rows = (await db()
    .prepare(`SELECT ${COLS} FROM crew_tasks t LEFT JOIN users u ON u.id = t.person_id WHERE t.workspace_id = ? AND t.person_id = ? AND t.group_id = ? AND t.group_id <> '' ORDER BY t.group_part ASC`)
    .all(actor.ws, actor.person, groupId)) as TaskRow[];
  if (!rows.length) throw new CrewError('not_found', 404);
  if (rows.some((r) => isActive(r.status))) throw new CrewError('still_running', 409);
  const ready = rows.filter((r) => r.status === 'done' && Number(r.files_changed) > 0 && /^[0-9a-f]{40}$/.test(r.base_sha));
  if (ready.length < 2) throw new CrewError('group_too_few', 409);
  // Las partes arrancan casi juntas, pero si la rama base se movió en el medio no parten del mismo commit.
  const baseSha = ready[0].base_sha;
  if (ready.some((r) => r.base_sha !== baseSha)) throw new CrewError('group_base_differs', 409);
  const first = ready[0];
  const conn = await ownConnection(actor, first);
  const token = open(conn.token);
  const parts = await Promise.all(ready.map(async (r) => ({ part: Number(r.group_part) || 0, files: await savedFiles(r.id, actor.ws) })));
  const merged = await mergeParts(parts, (path) => readFileAt(token, first.repo, baseSha, path));
  if (merged.conflicts.length) return { ok: false, conflicts: merged.conflicts };
  if (!merged.files.length) throw new CrewError('no_changes', 400);
  const key = createHash('sha256').update(JSON.stringify(merged.files.map((f) => [f.path, f.status, f.mode, f.content]))).digest('hex');
  const included = ready.map((r) => Number(r.group_part) || 0);
  const existing = await loadGroupRow(actor, groupId);
  const title = first.group_title || first.title;
  if (existing) {
    if (existing.merged_key === key) throw new CrewError('no_new_changes', 409);
    const pushed = await pushToBranch(token, { repo: first.repo, baseSha, branch: existing.branch, parentSha: existing.pr_sha, message: `Update from the parts: ${clip(title, 100)}`, files: merged.files });
    await db()
      .prepare('UPDATE crew_groups SET pr_sha = ?, merged_key = ?, parts = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND person_id = ? AND pr_sha = ?')
      .run(pushed.sha, key, JSON.stringify(included), nowIso(), groupId, actor.ws, actor.person, existing.pr_sha);
    return { ok: true, pr: groupPrDto((await loadGroupRow(actor, groupId))!) };
  }
  const branch = branchFor(title, groupId);
  const body = groupPrBody({
    title,
    text: opts.body,
    parts: ready.map((r) => ({ part: Number(r.group_part) || 0, title: r.title, branch: r.branch })),
    left: rows.filter((r) => !ready.includes(r)).map((r) => ({ part: Number(r.group_part) || 0, title: r.title })),
    baseBranch: first.base_branch,
    branch,
  });
  const pr = await openPullRequest(token, { repo: first.repo, baseBranch: first.base_branch, baseSha, branch, title: cleanPrTitle(opts.title) || clip(title, 120), body, files: merged.files, draft: opts.draft === true });
  const ts = nowIso();
  await db()
    .prepare(
      `INSERT INTO crew_groups (id, workspace_id, person_id, branch, pr_url, pr_number, pr_sha, merged_key, parts, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
    )
    .run(groupId, actor.ws, actor.person, branch, pr.url, pr.number, pr.sha, key, JSON.stringify(included), ts, ts);
  return { ok: true, pr: groupPrDto((await loadGroupRow(actor, groupId))!) };
}

/** Una persona sale del workspace: sus tareas (y sus VMs) se van con ella. */
export async function removePersonTasks(ws: string, person: string): Promise<void> {
  const rows = (await db()
    .prepare(`SELECT id, sandbox_name, status FROM crew_tasks WHERE workspace_id = ? AND person_id = ?`)
    .all(ws, person)) as Array<{ id: string; sandbox_name: string; status: string }>;
  for (const r of rows) if (isActive(r.status)) await stopRun({ sandboxName: r.sandbox_name });
  await db().prepare('DELETE FROM crew_task_results WHERE task_id IN (SELECT id FROM crew_tasks WHERE workspace_id = ? AND person_id = ?)').run(ws, person);
  await db().prepare('DELETE FROM crew_tasks WHERE workspace_id = ? AND person_id = ?').run(ws, person);
  await db().prepare('DELETE FROM crew_prefs WHERE workspace_id = ? AND person_id = ?').run(ws, person);
  await db().prepare('DELETE FROM crew_groups WHERE workspace_id = ? AND person_id = ?').run(ws, person);
}
