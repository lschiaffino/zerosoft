/**
 * Track — correr un flow de Flow sobre issues elegidos, como los Loops de
 * Linear que corren sobre una selección (⌘K › Run flow… en la lista, el
 * tablero o el issue abierto).
 *
 * Se pueden correr los flows habilitados con trigger manual o con un trigger
 * de issue creado o cambiado: cada issue arranca una corrida con los mismos
 * datos que traería ese evento (issue, project, data), así un flow armado para
 * los eventos de Track sirve tal cual. El filtro del trigger no se aplica:
 * quien elige los issues ya decidió.
 *
 * Quién: admins y owners (los mismos que pueden correr un flow en Flow), y
 * los demás miembros solo los flows que un admin marcó "Los miembros lo pueden
 * correr desde Track" (member_runnable); los invitados de Track no. La corrida
 * usa el acceso de quien la lanza si no es quien creó el flow (como "Test run"
 * en Flow), y solo con issues que esa persona ve. Server-only.
 */
import { getDb, type FlowFlowRow, type TrackProjectRow } from './db';
import { enqueueRun, kickFlowWorker } from './flow';
import { triggerNode, type FlowGraph } from './flow-schema';
import { toApiIssue } from './track-api';
import { canAccessTrackProject, getIssue, getProject, type TrackIssueWithStatus } from './track-data';

/** Eventos de Track cuyo flow se puede correr sobre issues elegidos. */
export const ISSUE_FLOW_EVENTS = ['issue.created', 'issue.updated'] as const;
export type IssueFlowEvent = (typeof ISSUE_FLOW_EVENTS)[number];

/** Issues por pedido (una selección grande se corre en partes). */
export const MAX_FLOW_ISSUES = 50;

export interface RunnableFlow {
  id: string;
  name: string;
  /** manual, o el evento del trigger (issue.created / issue.updated). */
  trigger: 'manual' | IssueFlowEvent;
}

/** ¿El flow se puede correr sobre issues? Habilitado, con trigger manual o de issue creado/cambiado. */
export function runnableTrigger(row: Pick<FlowFlowRow, 'enabled' | 'trigger_type' | 'trigger_event'>): RunnableFlow['trigger'] | null {
  if (!Number(row.enabled)) return null;
  if (row.trigger_type === 'trigger.manual') return 'manual';
  if (row.trigger_type === 'trigger.event' && (ISSUE_FLOW_EVENTS as readonly string[]).includes(row.trigger_event ?? '')) {
    return row.trigger_event as IssueFlowEvent;
  }
  return null;
}

/** Flows del workspace que se pueden correr sobre issues, por nombre (`membersOnly`: los marcados para miembros). */
export async function listRunnableFlows(workspaceId: string, opts: { membersOnly?: boolean } = {}): Promise<RunnableFlow[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT id, name, enabled, trigger_type, trigger_event FROM flow_flows
       WHERE user_id = ? AND enabled = 1 AND trigger_type IN ('trigger.manual', 'trigger.event')${opts.membersOnly ? ' AND member_runnable = 1' : ''}
       ORDER BY name COLLATE NOCASE, id`,
    )
    .all(workspaceId)) as Array<Pick<FlowFlowRow, 'id' | 'name' | 'enabled' | 'trigger_type' | 'trigger_event'>>;
  const out: RunnableFlow[] = [];
  for (const r of rows) {
    const trigger = runnableTrigger(r);
    if (trigger) out.push({ id: r.id, name: r.name, trigger });
  }
  return out;
}

/**
 * Datos del trigger para un issue: la forma de issue.updated (issue, project,
 * changes) más el issue completo de la API (data) y quién lo corrió.
 */
export function issueFlowInput(
  issue: TrackIssueWithStatus,
  project: Pick<TrackProjectRow, 'id' | 'name'>,
  trigger: RunnableFlow['trigger'],
  ranBy: { id: string; name: string | null },
  at: string = new Date().toISOString(),
): Record<string, unknown> {
  return {
    issue: {
      id: issue.id,
      identifier: issue.identifier,
      title: issue.title,
      priority: issue.priority,
      status: issue.status_name ?? null,
      assigneeId: issue.assignee_id,
    },
    project: { id: project.id, name: project.name },
    changes: [],
    source: 'track',
    data: toApiIssue(issue),
    ranBy,
    event: { type: trigger === 'manual' ? 'issue.selected' : trigger, at, manual: true },
  };
}

export type RunOnIssuesResult =
  | { ok: true; runIds: string[]; started: number; skipped: number; rateLimited: boolean }
  | { ok: false; error: 'not_found' | 'rate_limited' };

/**
 * Encola una corrida del flow por issue. Los issues que la persona no ve (u
 * otro workspace) se saltean sin decir nada de ellos. Si se llega al tope de
 * corridas del workspace, para ahí y lo dice.
 */
export async function runFlowOnIssues(opts: {
  workspaceId: string;
  teamId: string | null;
  person: { id: string; name: string | null };
  flowId: string;
  issueIds: string[];
  /** Quien lanza no es admin: solo flows marcados para miembros. */
  membersOnly?: boolean;
}): Promise<RunOnIssuesResult> {
  const row = (await getDb().prepare('SELECT * FROM flow_flows WHERE id = ? AND user_id = ?').get(opts.flowId, opts.workspaceId)) as
    | FlowFlowRow
    | undefined;
  const trigger = row ? runnableTrigger(row) : null;
  if (!row || !trigger || (opts.membersOnly && row.member_runnable !== 1)) return { ok: false, error: 'not_found' };
  let graph: FlowGraph;
  try {
    graph = JSON.parse(row.graph) as FlowGraph;
  } catch {
    return { ok: false, error: 'not_found' };
  }
  if (!triggerNode(graph)) return { ok: false, error: 'not_found' };
  // Corre con el acceso de quien la lanza si no creó el flow (nunca con el del dueño sobre datos ajenos).
  const actAs = opts.person.id !== row.created_by ? opts.person.id : null;
  const ids = [...new Set(opts.issueIds)].slice(0, MAX_FLOW_ISSUES);
  const runIds: string[] = [];
  let skipped = 0;
  let rateLimited = false;
  const at = new Date().toISOString();
  for (const issueId of ids) {
    const issue = await getIssue(issueId);
    const project = issue ? await getProject(issue.project_id) : undefined;
    if (!issue || !project || !(await canAccessTrackProject(project, opts.teamId, opts.workspaceId))) {
      skipped += 1;
      continue;
    }
    const input = issueFlowInput(issue, project, trigger, opts.person, at);
    const runId = await enqueueRun(row, 'manual', input, {
      ...(actAs ? { capturedBy: actAs, context: { graph, trigger: input, nodes: {}, actor: actAs } } : {}),
    });
    if (!runId) {
      rateLimited = true;
      break;
    }
    runIds.push(runId);
  }
  if (!runIds.length && rateLimited) return { ok: false, error: 'rate_limited' };
  if (runIds.length) kickFlowWorker();
  return { ok: true, runIds, started: runIds.length, skipped, rateLimited };
}
