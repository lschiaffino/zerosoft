/**
 * Crew desde Flow: el nodo "Crew: empezar una tarea" (`app.crew_task`). Con el disparador de horario de Flow es una
 * corrida programada (todos los días a las 9), y con cualquier otro disparador, una tarea por evento.
 *
 * Corre como quien editó el flow por última vez (`flow_flows.created_by`: si otra persona cambia el grafo, pasa a ser
 * ella), con sus repos de Fleet y su token, igual que si creara la tarea en la app. La tarea es privada de esa persona,
 * con los mismos topes (tareas a la vez, gasto del mes, tareas por hora) y el mismo aviso al terminar. Nunca corre
 * como la dueña del workspace. La salida del paso no lleva el pedido ni nada del repo: solo el id, el link, la rama y
 * el estado. Base: la misma escritura que crear la tarea desde la app; la VM la arranca after() o el cron de cada
 * minuto. Server-only.
 */
import { after } from 'next/server';
import { getDb } from '../db';
import { StepError } from '../flow-errors';
import { renderString } from '../flow-template';
import { rateLimit } from '../rate-limit';
import { createTask, startTask, type CrewActor } from './core';
import { crewFake } from './runner';
import { CREW_AGENTS, CrewError, LIMITS, modelFor, type CrewAgent, type TaskDto } from './types';

type Cfg = Record<string, unknown>;
type Ctx = Record<string, unknown>;

/** Campo del modelo según el agente (son listas distintas: cada una se elige en su select). */
export const CREW_FLOW_MODEL_FIELD: Record<CrewAgent, string> = { 'claude-code': 'claudeModel', codex: 'codexEffort', gemini: 'geminiModel' };

/** Opción del select de modelo que deja el del agente. */
export const CREW_FLOW_AGENT_DEFAULT = 'agent_default';

/** Errores que se arreglan solos con el tiempo (se libera un lugar, GitHub vuelve): el paso los puede reintentar. */
const RETRYABLE = new Set(['too_many_active', 'github_error', 'rate_limited']);

export interface CrewFlowInput {
  repo: string;
  baseBranch: string;
  title: string;
  prompt: string;
  agent: CrewAgent;
  model: string;
  githubIssue?: number;
}

/** Lee la config del nodo con las variables resueltas. Sin efectos: lo usan el paso y los tests. */
export function crewFlowInput(cfg: Cfg, tctx: Ctx): CrewFlowInput {
  const text = (key: string, max: number) => renderString(cfg[key] ?? '', tctx).trim().slice(0, max);
  const agent = (CREW_AGENTS as readonly string[]).includes(String(cfg.agent)) ? (cfg.agent as CrewAgent) : 'claude-code';
  const rawModel = String(cfg[CREW_FLOW_MODEL_FIELD[agent]] ?? '');
  // 'agent_default' o vacío: el modelo del agente. Otro valor que no es de ese agente lo rechaza createTask.
  const model = rawModel === CREW_FLOW_AGENT_DEFAULT ? '' : rawModel;
  if (model && !modelFor(agent, model)) throw new StepError('crew_model_not_available');
  const issueRaw = text('githubIssue', 20).replace(/^#/, '');
  let githubIssue: number | undefined;
  if (issueRaw) {
    const n = Number(issueRaw);
    if (!Number.isInteger(n) || n < 1 || n > 999_999_999) throw new StepError('crew_gh_issue_not_found');
    githubIssue = n;
  }
  const input: CrewFlowInput = {
    repo: text('repo', 141),
    baseBranch: text('baseBranch', LIMITS.branch),
    title: text('title', LIMITS.title),
    prompt: text('prompt', LIMITS.prompt),
    agent,
    model,
    ...(githubIssue ? { githubIssue } : {}),
  };
  if (!input.repo) throw new StepError('missing_repo');
  if (!input.prompt && !githubIssue) throw new StepError('missing_prompt');
  return input;
}

/** Quien corre el paso, si sigue en el workspace, no está suspendida y puede usar Crew (las tres capas, como la sesión). */
async function flowActor(ws: string, personId: string): Promise<CrewActor> {
  const user = (await getDb().prepare('SELECT id, email, name, suspended_at FROM users WHERE id = ?').get(personId)) as
    | { id: string; email: string | null; name: string | null; suspended_at: string | null }
    | undefined;
  if (!user || user.suspended_at) throw new StepError('crew_no_access');
  const { personCanUseApp } = await import('../workspace-apps');
  const access = await personCanUseApp(ws, personId, 'crew');
  if (!access) throw new StepError('crew_no_access');
  const email = (user.email ?? '').toLowerCase();
  return { ws, person: personId, email, name: user.name ?? email, admin: access.role === 'owner' || access.role === 'admin' };
}

/** Salida del paso: lo justo para enlazar o seguir el flow, sin el pedido ni nada del repo. */
export function crewFlowOutput(task: Pick<TaskDto, 'id' | 'title' | 'repo' | 'branch' | 'baseBranch' | 'agent' | 'model' | 'status'> & { ghIssue?: number | null }) {
  return {
    task: {
      id: task.id,
      title: task.title,
      repo: task.repo,
      branch: task.branch,
      baseBranch: task.baseBranch,
      agent: task.agent,
      model: task.model || null,
      status: task.status,
      githubIssue: task.ghIssue ?? null,
      url: `/app/crew/t/${task.id}`,
    },
  };
}

/** Arranca la VM después de responder si hay un pedido en curso; si no, en segundo plano. El cron la toma si no llega. */
function kickStart(id: string): void {
  const job = () => startTask(id).catch(() => null);
  try {
    after(job);
  } catch {
    void job();
  }
}

/** El paso: crea la tarea en cola como quien editó el flow y la arranca. */
export async function crewTaskFlowNode(ws: string, personId: string, cfg: Cfg, tctx: Ctx) {
  const input = crewFlowInput(cfg, tctx);
  const actor = await flowActor(ws, personId);
  // El mismo tope por hora que crear desde la app (comparten la cuenta): un horario cada minuto no llena la cola.
  if (!crewFake() && process.env.RATE_LIMIT_DISABLED !== 'true') {
    const r = await rateLimit(`crew:create:${actor.person}`, 60, 3600);
    if (!r.ok) throw new StepError('crew_rate_limited', true);
  }
  try {
    const task = await createTask(actor, {
      repo: input.repo,
      baseBranch: input.baseBranch || undefined,
      prompt: input.prompt,
      title: input.title || undefined,
      agent: input.agent,
      model: input.model,
      ghIssue: input.githubIssue,
    });
    kickStart(task.id);
    return crewFlowOutput(task);
  } catch (err) {
    if (err instanceof CrewError) throw new StepError(`crew_${err.code}`, RETRYABLE.has(err.code));
    throw err;
  }
}
