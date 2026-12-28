/**
 * Flow — seguir una corrida como un chat con su agente (como los Loops de
 * Linear): lo que hizo, paso a paso (mensajes del agente, cada paso o
 * herramienta con su salida, las esperas de aprobación) y mensajes de
 * seguimiento.
 *
 * Quién ve qué:
 * - Estados y nombres de los pasos: quien puede ver las corridas del flow
 *   (como la lista de corridas).
 * - Datos (lo que dijo el agente, entradas y salidas, el issue): solo quien
 *   capturó la corrida (canSeeRunData), igual que el detalle de corridas.
 * - Mandar un mensaje: quien ve los datos y además puede correr el flow
 *   (admins, o miembros en un flow que un admin marcó para miembros).
 *
 * El seguimiento va a la conversación de Agents del paso "Agente" de la
 * corrida cuando esa conversación es de quien escribe (sigue con sus
 * herramientas y su memoria); si no, responde la IA de Flow con lo que hizo
 * la corrida como contexto (solo datos que quien escribe ya ve). Server-only.
 */
import { getDb, type FlowFlowRow, type FlowRunMessageRow, type FlowRunRow } from './db';
import { canSeeRunData, getRunWithSteps, nowIso, parseJson, type FlowRunViewer, type FlowStepDto } from './flow';

/** Lo que se ve de una aprobación en el chat. */
export type RunChatApprovalState = 'pending' | 'approved' | 'rejected' | 'expired' | 'closed';

export type RunChatItem =
  | { kind: 'start'; id: string; at: string; by: string | null; issue: { identifier: string; title: string } | null; trigger: string }
  /** Lo que el flow le pidió al agente (paso Agente o Texto con IA). */
  | { kind: 'prompt'; id: string; at: string; nodeId: string; nodeType: string; text: string }
  /** Respuesta del agente en un paso de IA (o el paso todavía corriendo). */
  | { kind: 'agent'; id: string; at: string; nodeId: string; nodeType: string; text: string; tools: string[]; status: FlowStepDto['status']; error: string | null }
  /** Un paso o herramienta, con su salida. */
  | {
      kind: 'step';
      id: string;
      at: string;
      nodeId: string;
      nodeType: string;
      status: FlowStepDto['status'];
      error: string | null;
      input: unknown;
      output: unknown;
      dry: boolean;
      startedAt: string;
      finishedAt: string | null;
    }
  | { kind: 'approval'; id: string; at: string; nodeId: string; state: RunChatApprovalState; subject: string; message: string; recipients: number; comment: string }
  /** Seguimiento: lo que escribió una persona. */
  | { kind: 'person'; id: string; at: string; text: string; author: string | null; mine: boolean }
  /** Seguimiento: lo que respondió el agente. */
  | { kind: 'reply'; id: string; at: string; text: string; tools: string[] }
  | { kind: 'end'; id: string; at: string; status: 'success' | 'failed'; error: string | null };

export type RunChatMode = 'agent' | 'assistant';

/** Por qué no se puede escribir (o null si se puede). */
export type RunChatBlocked = 'data_hidden' | 'not_allowed' | 'running' | 'held' | null;

export interface RunChatDto {
  run: {
    id: string;
    flowId: string;
    flowName: string;
    status: FlowRunRow['status'];
    dryRun: boolean;
    held: boolean;
    createdAt: string;
    finishedAt: string | null;
    dataHidden: boolean;
  };
  items: RunChatItem[];
  /** A quién va el seguimiento: el agente de Agents de la corrida o la IA de Flow. */
  mode: RunChatMode;
  /** Nombre del agente (modo agent). */
  agentName: string | null;
  blocked: RunChatBlocked;
}

const AI_PROMPT_TYPES = new Set(['ai.agent', 'ai.text']);
const AI_TYPES = new Set(['ai.agent', 'ai.text', 'ai.extract']);

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function isDry(output: unknown): boolean {
  const o = obj(output);
  return o.dryRun === true && o.skipped === true;
}

function approvalState(step: FlowStepDto): RunChatApprovalState {
  const out = obj(step.output);
  if (step.status === 'waiting') return 'pending';
  if (out.decision === 'approved' || out.decision === 'rejected') return out.decision;
  if (out.timedOut === true) return 'expired';
  if (isDry(step.output)) return 'approved';
  return 'closed';
}

/** Texto de la respuesta de un paso de IA (Agente, Texto, Extraer). */
function agentText(step: FlowStepDto): string {
  const out = obj(step.output);
  if (step.nodeType === 'ai.agent') return str(out.reply);
  if (step.nodeType === 'ai.text') return str(out.text);
  // Extraer / clasificar: la salida es un objeto; se muestra como datos.
  const { usage: _u, ...rest } = out;
  return Object.keys(rest).length ? JSON.stringify(rest, null, 2) : '';
}

/**
 * Arma el chat de una corrida con sus pasos y sus mensajes (pura: la usan la
 * ruta y los tests). Con `dataHidden`, solo estados y nombres de los pasos.
 */
export function buildRunChatItems(
  run: { id: string; status: FlowRunRow['status']; createdAt: string; finishedAt: string | null; error: string | null; input: unknown },
  steps: FlowStepDto[],
  messages: Array<Pick<FlowRunMessageRow, 'id' | 'role' | 'text' | 'meta' | 'created_at' | 'author_id'> & { author_name?: string | null }>,
  opts: { dataHidden: boolean; viewerId?: string | null },
): RunChatItem[] {
  const items: RunChatItem[] = [];
  const hidden = opts.dataHidden;
  const input = hidden ? {} : obj(run.input);
  const trigger = steps.find((s) => s.nodeType.startsWith('trigger.'));
  const issue = obj(input.issue);
  items.push({
    kind: 'start',
    id: `start-${run.id}`,
    at: run.createdAt,
    by: hidden ? null : str(obj(input.ranBy).name) || null,
    issue: !hidden && str(issue.identifier) ? { identifier: str(issue.identifier), title: str(issue.title) } : null,
    trigger: trigger?.nodeType ?? '',
  });
  for (const s of steps) {
    if (s.nodeType.startsWith('trigger.')) continue;
    if (s.nodeType === 'logic.approval') {
      const out = hidden ? {} : obj(s.output);
      items.push({
        kind: 'approval',
        id: s.id,
        at: s.startedAt,
        nodeId: s.nodeId,
        state: approvalState(s),
        subject: str(out.subject),
        message: str(out.message),
        recipients: Array.isArray(out.to) ? out.to.length : 0,
        comment: str(out.comment),
      });
      continue;
    }
    if (AI_TYPES.has(s.nodeType) && !isDry(s.output)) {
      const cfg = hidden ? {} : obj(s.input);
      const prompt = s.nodeType === 'ai.agent' ? str(cfg.message) : s.nodeType === 'ai.text' ? str(cfg.prompt) : '';
      if (AI_PROMPT_TYPES.has(s.nodeType) && prompt.trim()) {
        items.push({ kind: 'prompt', id: `${s.id}-prompt`, at: s.startedAt, nodeId: s.nodeId, nodeType: s.nodeType, text: prompt });
      }
      const out = hidden ? {} : obj(s.output);
      items.push({
        kind: 'agent',
        id: s.id,
        at: s.finishedAt ?? s.startedAt,
        nodeId: s.nodeId,
        nodeType: s.nodeType,
        text: hidden ? '' : agentText(s),
        tools: Array.isArray(out.tools) ? out.tools.filter((t): t is string => typeof t === 'string') : [],
        status: s.status,
        error: s.error,
      });
      continue;
    }
    items.push({
      kind: 'step',
      id: s.id,
      at: s.startedAt,
      nodeId: s.nodeId,
      nodeType: s.nodeType,
      status: s.status,
      error: s.error,
      input: hidden ? null : s.input,
      output: hidden ? null : s.output,
      dry: !hidden && isDry(s.output),
      startedAt: s.startedAt,
      finishedAt: s.finishedAt,
    });
  }
  // Fin de la corrida (antes del seguimiento, que viene después).
  if ((run.status === 'success' || run.status === 'failed') && run.finishedAt) {
    // El error se muestra una vez: si ya está en un paso, el fin no lo repite.
    const inStep = steps.some((s) => s.error);
    items.push({
      kind: 'end',
      id: `end-${run.id}`,
      at: run.finishedAt,
      status: run.status,
      error: run.status === 'failed' && !inStep ? (run.error ?? null) : null,
    });
  }
  if (!hidden) {
    for (const m of messages) {
      const meta = parseJson<Record<string, unknown>>(m.meta, {});
      if (m.role === 'person') {
        items.push({
          kind: 'person',
          id: m.id,
          at: m.created_at,
          text: m.text,
          author: m.author_name ?? null,
          mine: Boolean(opts.viewerId && m.author_id === opts.viewerId),
        });
      } else {
        items.push({
          kind: 'reply',
          id: m.id,
          at: m.created_at,
          text: m.text,
          tools: Array.isArray(meta.tools) ? (meta.tools as unknown[]).filter((t): t is string => typeof t === 'string') : [],
        });
      }
    }
  }
  return items;
}

/** Lo que hizo la corrida, en texto, para la IA (recortado y sin secretos). */
export function runTranscript(items: RunChatItem[]): string {
  const clip = (v: unknown, n: number) => {
    const s = typeof v === 'string' ? v : JSON.stringify(v ?? null);
    return s.length > n ? `${s.slice(0, n)}…` : s;
  };
  const lines: string[] = [];
  for (const it of items) {
    switch (it.kind) {
      case 'start':
        lines.push(`Run started${it.by ? ` by ${it.by}` : ''}${it.issue ? ` on issue ${it.issue.identifier} "${it.issue.title}"` : ''} (${it.trigger}).`);
        break;
      case 'prompt':
        lines.push(`Flow asked the agent (${it.nodeId}): ${clip(it.text, 2000)}`);
        break;
      case 'agent':
        lines.push(`Agent (${it.nodeId}, ${it.status})${it.tools.length ? ` used ${it.tools.join(', ')}` : ''}: ${it.error ? `error ${it.error}` : clip(it.text, 3000)}`);
        break;
      case 'step':
        lines.push(`Step ${it.nodeId} (${it.nodeType}) ${it.dry ? 'dry run' : it.status}${it.error ? ` error ${it.error}` : ''}: ${clip(it.output, 1500)}`);
        break;
      case 'approval':
        lines.push(`Approval ${it.nodeId}: ${it.state}${it.subject ? ` "${clip(it.subject, 200)}"` : ''}${it.comment ? ` comment: ${clip(it.comment, 500)}` : ''}`);
        break;
      case 'end':
        lines.push(`Run ${it.status}${it.error ? `: ${it.error}` : ''}.`);
        break;
      default:
        break;
    }
  }
  return lines.join('\n');
}

/** Flow de la corrida (scoped al workspace). */
async function runFlow(workspaceId: string, flowId: string): Promise<Pick<FlowFlowRow, 'id' | 'name' | 'member_runnable' | 'created_by'> | null> {
  return ((await getDb()
    .prepare('SELECT id, name, member_runnable, created_by FROM flow_flows WHERE id = ? AND user_id = ?')
    .get(flowId, workspaceId)) as Pick<FlowFlowRow, 'id' | 'name' | 'member_runnable' | 'created_by'> | undefined) ?? null;
}

/**
 * Conversación de Agents a la que sigue el chat: la del último paso Agente
 * que terminó bien, si es de quien escribe (la abrió con su acceso) y el
 * agente sigue en el workspace.
 */
async function agentTarget(
  workspaceId: string,
  steps: FlowStepDto[],
  personId: string,
): Promise<{ agent: import('./db').AgentRow; conversationId: string } | null> {
  const step = [...steps].reverse().find((s) => s.nodeType === 'ai.agent' && s.status === 'success' && str(obj(s.output).conversationId));
  if (!step) return null;
  const { getConversationRow, getAgentRow } = await import('./agents');
  const conv = await getConversationRow(str(obj(step.output).conversationId));
  if (!conv || conv.user_id !== workspaceId || conv.channel !== 'api' || conv.created_by !== personId) return null;
  const agent = await getAgentRow(workspaceId, conv.agent_id);
  if (!agent || agent.enabled !== 1) return null;
  return { agent, conversationId: conv.id };
}

async function listMessages(runId: string): Promise<Array<FlowRunMessageRow & { author_name: string | null }>> {
  return (await getDb()
    .prepare(
      `SELECT m.*, COALESCE(NULLIF(u.name, ''), u.email) AS author_name FROM flow_run_messages m
       LEFT JOIN users u ON u.id = m.author_id
       WHERE m.run_id = ? ORDER BY m.created_at ASC, m.rowid ASC LIMIT 400`,
    )
    .all(runId)) as Array<FlowRunMessageRow & { author_name: string | null }>;
}

export interface RunChatAccess {
  viewer: FlowRunViewer;
  /** Puede correr el flow: admin, o miembro (no invitado) si el flow está marcado para miembros. */
  canRun: (flow: Pick<FlowFlowRow, 'member_runnable'>) => boolean;
}

/** El chat de una corrida para quien mira (null = no existe en el workspace). */
export async function getRunChat(workspaceId: string, runId: string, access: RunChatAccess): Promise<RunChatDto | null> {
  const run = await getRunWithSteps(workspaceId, runId, access.viewer);
  if (!run) return null;
  const flow = await runFlow(workspaceId, run.flowId);
  if (!flow) return null;
  const dataHidden = run.dataHidden === true;
  const messages = dataHidden ? [] : await listMessages(runId);
  const items = buildRunChatItems(run, run.steps, messages, { dataHidden, viewerId: access.viewer.personId });
  const target = dataHidden ? null : await agentTarget(workspaceId, run.steps, access.viewer.personId);
  let blocked: RunChatBlocked = null;
  if (dataHidden) blocked = 'data_hidden';
  else if (!access.canRun(flow)) blocked = 'not_allowed';
  else if (run.held) blocked = 'held';
  else if (run.status === 'queued' || run.status === 'running') blocked = 'running';
  return {
    run: {
      id: run.id,
      flowId: run.flowId,
      flowName: flow.name,
      status: run.status,
      dryRun: run.dryRun,
      held: run.held,
      createdAt: run.createdAt,
      finishedAt: run.finishedAt,
      dataHidden,
    },
    items,
    mode: target ? 'agent' : 'assistant',
    agentName: target?.agent.name ?? null,
    blocked,
  };
}

export type FollowUpResult =
  | { ok: true; chat: RunChatDto }
  | { ok: false; error: 'not_found' | 'forbidden' | 'run_busy' | 'rate_limited' | 'ai_disabled' | 'ai_error' | 'agent_error' };

/** Tope de mensajes de seguimiento por persona y hora. */
function followUpsPerHour(): number {
  const n = Number(process.env.FLOW_RUN_CHAT_PER_HOUR);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 60;
}

/**
 * Manda un mensaje de seguimiento y guarda la respuesta del agente. Si la
 * respuesta falla, el mensaje no queda (quien escribe lo reintenta).
 */
export async function sendRunFollowUp(
  workspaceId: string,
  runId: string,
  text: string,
  access: RunChatAccess,
  locale: string,
): Promise<FollowUpResult> {
  const before = await getRunChat(workspaceId, runId, access);
  if (!before) return { ok: false, error: 'not_found' };
  if (before.blocked === 'data_hidden' || before.blocked === 'not_allowed') return { ok: false, error: 'forbidden' };
  if (before.blocked) return { ok: false, error: 'run_busy' };
  const personId = access.viewer.personId;
  if (process.env.RATE_LIMIT_DISABLED !== 'true') {
    const { rateLimit } = await import('./rate-limit');
    if (!(await rateLimit(`flow-run-chat:${personId}`, followUpsPerHour(), 3600)).ok) return { ok: false, error: 'rate_limited' };
  }
  const body = text.trim().slice(0, 4000);
  const db = getDb();
  const personMsgId = crypto.randomUUID();
  await db
    .prepare("INSERT INTO flow_run_messages (id, run_id, user_id, author_id, role, text, meta, created_at) VALUES (?, ?, ?, ?, 'person', ?, '{}', ?)")
    .run(personMsgId, runId, workspaceId, personId, body, nowIso());
  let reply: { text: string; tools: string[]; mode: RunChatMode };
  try {
    const run = await getRunWithSteps(workspaceId, runId, access.viewer);
    const target = run ? await agentTarget(workspaceId, run.steps, personId) : null;
    if (target) {
      const { sendAgentMessage } = await import('./agents');
      const res = await sendAgentMessage({
        agent: target.agent,
        channel: 'api',
        source: 'flow',
        text: body,
        conversationId: target.conversationId,
        createdBy: personId,
      });
      reply = { text: res.result.text, tools: res.result.toolCalls.map((c) => c.tool), mode: 'agent' };
    } else {
      const { answerRunFollowUp, redactSecretsInText } = await import('./flow-ai');
      const history = before.items
        .filter((i): i is Extract<RunChatItem, { kind: 'person' | 'reply' }> => i.kind === 'person' || i.kind === 'reply')
        .map((i) => ({ role: i.kind === 'person' ? ('person' as const) : ('agent' as const), text: i.text }));
      const answer = await answerRunFollowUp(
        workspaceId,
        { flowName: before.run.flowName, transcript: redactSecretsInText(runTranscript(before.items)), history, question: body },
        locale,
      );
      reply = { text: answer, tools: [], mode: 'assistant' };
    }
  } catch (err) {
    await db.prepare('DELETE FROM flow_run_messages WHERE id = ?').run(personMsgId);
    return { ok: false, error: followUpError(err) };
  }
  await db
    .prepare("INSERT INTO flow_run_messages (id, run_id, user_id, author_id, role, text, meta, created_at) VALUES (?, ?, ?, NULL, 'agent', ?, ?, ?)")
    .run(crypto.randomUUID(), runId, workspaceId, reply.text.slice(0, 20_000) || '…', JSON.stringify({ tools: reply.tools, mode: reply.mode }), nowIso());
  const chat = await getRunChat(workspaceId, runId, access);
  return chat ? { ok: true, chat } : { ok: false, error: 'not_found' };
}

function followUpError(err: unknown): 'rate_limited' | 'ai_disabled' | 'ai_error' | 'agent_error' {
  const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
  const message = err instanceof Error ? err.message : '';
  if (code === 'rate_limited' || message === 'rate_limited') return 'rate_limited';
  if (code === 'ai_disabled' || message === 'ai_disabled') return 'ai_disabled';
  if (err && typeof err === 'object' && (err as { name?: string }).name === 'AgentError') return 'agent_error';
  return 'ai_error';
}

export interface IssueRunDto {
  id: string;
  flowId: string;
  flowName: string;
  status: FlowRunRow['status'];
  dryRun: boolean;
  createdAt: string;
  finishedAt: string | null;
  /** Quien mira puede ver lo que hizo (si no, solo el estado). */
  canOpen: boolean;
}

/** Corridas de flows sobre un issue de Track (las más nuevas primero). Quien llama ya validó el acceso al issue. */
export async function listIssueRuns(workspaceId: string, issueId: string, viewer: FlowRunViewer, limit = 20): Promise<IssueRunDto[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT r.id, r.flow_id, r.status, r.dry_run, r.created_at, r.finished_at, r.captured_by, f.name AS flow_name
       FROM flow_runs r JOIN flow_flows f ON f.id = r.flow_id AND f.user_id = r.user_id
       WHERE r.user_id = ? AND r.issue_id = ?
       ORDER BY r.created_at DESC LIMIT ?`,
    )
    .all(workspaceId, issueId, Math.min(Math.max(limit, 1), 50))) as Array<
    Pick<FlowRunRow, 'id' | 'flow_id' | 'status' | 'dry_run' | 'created_at' | 'finished_at' | 'captured_by'> & { flow_name: string }
  >;
  return rows.map((r) => ({
    id: r.id,
    flowId: r.flow_id,
    flowName: r.flow_name,
    status: r.status,
    dryRun: r.dry_run === 1,
    createdAt: r.created_at,
    finishedAt: r.finished_at,
    canOpen: canSeeRunData(viewer, r),
  }));
}
