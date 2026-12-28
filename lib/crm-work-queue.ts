/**
 * CRM — cola de trabajo diaria (como "Start tasks" de HubSpot): las tareas
 * abiertas vencidas y de hoy, incluidos los pasos manuales de las secuencias,
 * con el contexto del registro para trabajarlas una por una sin salir de la
 * cola. Server-only. Completar, posponer y borrar usan la API de actividades.
 */
import { getDb } from './db';
import { activityScopeSql, type OwnerScope } from './crm-visibility';
import { maskPrivateRefs } from './crm-record-scope';
import { dayRangeUtc } from './user-tz';
import { taskStatusOf, type TaskStatus } from './tasks-shared';

export type QueueScope = 'due' | 'overdue' | 'today' | 'upcoming' | 'all';
export const QUEUE_SCOPES: readonly QueueScope[] = ['due', 'overdue', 'today', 'upcoming', 'all'];

export interface QueueTask {
  id: string;
  subject: string;
  body: string;
  due_at: string | null;
  overdue: boolean;
  owner_id: string | null;
  /** Tipo de tarea: '' = to-do, 'call' o 'email'. */
  kind: '' | 'call' | 'email';
  /** Estado de la tarea abierta (lib/tasks-shared.ts), elegible desde la cola. */
  status: Exclude<TaskStatus, 'completed'>;
  sequence: { id: string; name: string } | null;
  contact: {
    id: string;
    name: string;
    email: string;
    phone: string;
    job_title: string;
    company_name: string | null;
    /** La empresa del contacto es un registro que la persona no ve. */
    company_private?: boolean;
  } | null;
  company: { id: string; name: string; domain: string; phone: string } | null;
  deal: { id: string; name: string; amount: number; currency: string; stage: string | null } | null;
}

interface QueueRow {
  id: string;
  subject: string;
  body: string;
  due_at: string | null;
  owner_id: string | null;
  task_kind: string | null;
  task_status: string | null;
  sequence_id: string | null;
  sequence_name: string | null;
  contact_id: string | null;
  c_first: string | null;
  c_last: string | null;
  c_email: string | null;
  c_phone: string | null;
  c_title: string | null;
  c_company: string | null;
  c_company_id?: string | null;
  c_company_private?: boolean;
  company_id: string | null;
  co_name: string | null;
  co_domain: string | null;
  co_phone: string | null;
  deal_id: string | null;
  d_name: string | null;
  d_amount: number | null;
  d_currency: string | null;
  d_stage: string | null;
}

export function parseQueueScope(v: unknown): QueueScope {
  return typeof v === 'string' && (QUEUE_SCOPES as readonly string[]).includes(v) ? (v as QueueScope) : 'due';
}

/**
 * Tareas abiertas de la cola: vencidas y/o de hoy (en la zona horaria de la
 * persona), de la más vieja a la más nueva. `ownerId` = de quién es la cola.
 */
export async function listQueueTasks(
  workspaceId: string,
  opts: {
    ownerId?: string | null;
    scope?: QueueScope;
    timeZone?: string;
    ownerScope?: OwnerScope;
    now?: Date;
    limit?: number;
    /** Quien lee: las tareas de chats de Lines que no ve, sin su texto (lib/crm-chat-privacy.ts). */
    chatReader?: import('./crm-chat-privacy').ChatReader | null;
    /**
     * Cola desde una vista o una cola con nombre (A3): las condiciones de
     * lib/crm-tasks-index.ts taskFilterWhere (workspace, vencimiento, filtros y
     * alcance ya incluidos). Con esto no se usan scope, ownerId ni ownerScope.
     */
    filter?: { where: string[]; args: Array<string | number> };
  } = {},
): Promise<QueueTask[]> {
  const { start, end } = dayRangeUtc(opts.timeZone ?? 'UTC', opts.now ?? new Date());
  const scope = opts.scope ?? 'due';
  const where: string[] = opts.filter ? [...opts.filter.where, 'a.done = 0'] : ["a.user_id = ?", "a.type = 'task'", 'a.done = 0', 'a.due_at IS NOT NULL'];
  const args: Array<string | number> = opts.filter ? [...opts.filter.args] : [workspaceId];
  if (opts.filter) {
    // Ya filtrado (vencimiento, owner, alcance): nada más que sumar.
  } else if (scope === 'upcoming' || scope === 'all') {
    // Sin fecha también entra (como en el listado).
    where.pop();
    if (scope === 'upcoming') {
      where.push('(a.due_at IS NULL OR a.due_at > ?)');
      args.push(end);
    }
  } else if (scope === 'overdue') {
    where.push('a.due_at < ?');
    args.push(start);
  } else if (scope === 'today') {
    where.push('a.due_at >= ? AND a.due_at <= ?');
    args.push(start, end);
  } else {
    where.push('a.due_at <= ?');
    args.push(end);
  }
  if (opts.ownerId && !opts.filter) {
    where.push('COALESCE(a.owner_id, a.user_id) = ?');
    args.push(opts.ownerId);
  }
  const vis = opts.filter ? { sql: '', args: [] as string[] } : activityScopeSql('a', opts.ownerScope);
  if (vis.sql) {
    where.push(vis.sql);
    args.push(...vis.args);
  }
  args.push(Math.min(opts.limit ?? 200, 500));
  const rows = (await getDb()
    .prepare(
      `SELECT a.id, a.subject, a.body, a.due_at, a.owner_id, a.task_kind, a.task_status, a.sequence_id, sq.name AS sequence_name,
         a.contact_id, c.first_name AS c_first, c.last_name AS c_last, c.email AS c_email, c.phone AS c_phone,
         c.job_title AS c_title, cco.name AS c_company, cco.id AS c_company_id,
         a.company_id, co.name AS co_name, co.domain AS co_domain, co.phone AS co_phone,
         a.deal_id, d.name AS d_name, d.amount AS d_amount, d.currency AS d_currency, st.name AS d_stage
       FROM crm_activities a
       LEFT JOIN crm_contacts c ON c.id = a.contact_id
       LEFT JOIN crm_companies cco ON cco.id = c.company_id
       LEFT JOIN crm_companies co ON co.id = a.company_id
       LEFT JOIN crm_deals d ON d.id = a.deal_id
       LEFT JOIN crm_stages st ON st.id = d.stage_id
       LEFT JOIN crm_sequences sq ON sq.id = a.sequence_id
       WHERE ${where.join(' AND ')}
       ORDER BY a.due_at IS NULL, a.due_at ASC, a.created_at ASC
       LIMIT ?`,
    )
    .all(...args)) as QueueRow[];
  // La empresa del contacto que la persona no ve sale como "Registro privado".
  const masked = await maskPrivateRefs(
    workspaceId,
    rows,
    [{ table: 'crm_companies', id: 'c_company_id', fields: ['c_company'], flag: 'c_company_private' }],
    opts.ownerScope,
  );
  const { redactChatTasks } = await import('./crm-chat-privacy');
  return (await redactChatTasks(workspaceId, masked, opts.chatReader)).map((r) => toQueueTask(r, start));
}

function toQueueTask(r: QueueRow, todayStart: string): QueueTask {
  return {
    id: r.id,
    subject: r.subject,
    body: r.body,
    due_at: r.due_at,
    overdue: !!r.due_at && r.due_at < todayStart,
    owner_id: r.owner_id,
    kind: r.task_kind === 'call' || r.task_kind === 'email' ? r.task_kind : '',
    status: taskStatusOf({ done: 0, task_status: r.task_status }) as Exclude<TaskStatus, 'completed'>,
    sequence: r.sequence_id ? { id: r.sequence_id, name: r.sequence_name ?? '' } : null,
    contact: r.contact_id
      ? {
          id: r.contact_id,
          name: [r.c_first, r.c_last].filter(Boolean).join(' ').trim() || (r.c_email ?? ''),
          email: r.c_email ?? '',
          phone: r.c_phone ?? '',
          job_title: r.c_title ?? '',
          company_name: r.c_company,
          ...(r.c_company_private ? { company_private: true } : {}),
        }
      : null,
    company: r.company_id ? { id: r.company_id, name: r.co_name ?? '', domain: r.co_domain ?? '', phone: r.co_phone ?? '' } : null,
    deal: r.deal_id
      ? { id: r.deal_id, name: r.d_name ?? '', amount: Number(r.d_amount ?? 0), currency: r.d_currency ?? 'USD', stage: r.d_stage }
      : null,
  };
}

/** Cuántas tareas tiene la cola (para el botón "Empezar cola"). */
export async function countQueueTasks(
  workspaceId: string,
  opts: { ownerId?: string | null; timeZone?: string; ownerScope?: OwnerScope; now?: Date } = {},
): Promise<number> {
  const { end } = dayRangeUtc(opts.timeZone ?? 'UTC', opts.now ?? new Date());
  const where = ["a.user_id = ?", "a.type = 'task'", 'a.done = 0', 'a.due_at IS NOT NULL', 'a.due_at <= ?'];
  const args: Array<string | number> = [workspaceId, end];
  if (opts.ownerId) {
    where.push('COALESCE(a.owner_id, a.user_id) = ?');
    args.push(opts.ownerId);
  }
  const vis = activityScopeSql('a', opts.ownerScope);
  if (vis.sql) {
    where.push(vis.sql);
    args.push(...vis.args);
  }
  const row = (await getDb()
    .prepare(`SELECT COUNT(*) AS c FROM crm_activities a WHERE ${where.join(' AND ')}`)
    .get(...args)) as { c: number } | undefined;
  return Number(row?.c ?? 0);
}

/**
 * Posponer: la nueva fecha según la opción, en la zona de la persona.
 * 'tomorrow' y 'next_week' caen a las 9:00 locales; '1h' y '3h' desde ahora.
 */
export type SnoozeOption = '1h' | '3h' | 'tomorrow' | 'two_days' | 'next_week';
export const SNOOZE_OPTIONS: readonly SnoozeOption[] = ['1h', '3h', 'tomorrow', 'two_days', 'next_week'];

export function snoozeUntil(option: SnoozeOption, timeZone: string, now: Date = new Date()): Date {
  if (option === '1h') return new Date(now.getTime() + 3_600_000);
  if (option === '3h') return new Date(now.getTime() + 3 * 3_600_000);
  const days = option === 'tomorrow' ? 1 : option === 'two_days' ? 2 : 7;
  const { start } = dayRangeUtc(timeZone, now);
  const startMs = new Date(`${start.replace(' ', 'T')}Z`).getTime();
  return new Date(startMs + days * 86_400_000 + 9 * 3_600_000);
}
