/**
 * CRM tickets: SLAs por prioridad (lib/crm-ticket-sla-shared.ts). Server-only.
 *
 * La política vive en crm_ticket_slas (una fila por prioridad) y el horario
 * laboral, si hay, en crm_ticket_sla_hours (una fila por workspace). La primera
 * respuesta de un ticket es el primer email o la primera llamada que no es
 * entrante en su timeline.
 */
import { getDb, type Db } from './db';
import { CRM_TICKET_PRIORITIES, type CrmTicketPriority } from './crm-tickets-shared';
import {
  SLA_DUE_SOON_SHARE,
  dbTimeMs,
  sanitizeSlaHours,
  sanitizeSlaPolicy,
  subBusinessMs,
  toDbTime,
  type SlaBusinessHours,
  type SlaFilter,
  type SlaPolicy,
} from './crm-ticket-sla-shared';

export * from './crm-ticket-sla-shared';

/** La política del workspace, con su horario laboral en `hours` si lo tiene. */
export async function getTicketSlaPolicy(workspaceId: string, db: Db = getDb()): Promise<SlaPolicy> {
  const rows = (await db
    .prepare('SELECT priority, response_minutes, close_minutes FROM crm_ticket_slas WHERE user_id = ?')
    .all(workspaceId)) as Array<{ priority: string; response_minutes: number | null; close_minutes: number | null }>;
  const out: SlaPolicy = {};
  for (const r of rows) {
    if (!(CRM_TICKET_PRIORITIES as readonly string[]).includes(r.priority)) continue;
    if (!r.response_minutes && !r.close_minutes) continue;
    out[r.priority as CrmTicketPriority] = { response: r.response_minutes || null, close: r.close_minutes || null };
  }
  const hours = await getTicketSlaHours(workspaceId, db);
  if (hours) out.hours = hours;
  return out;
}

/** Guarda la política entera (lo que no viene queda sin meta). Devuelve lo guardado, sin el horario. */
export async function saveTicketSlaPolicy(workspaceId: string, input: unknown, db: Db = getDb()): Promise<SlaPolicy> {
  const policy = sanitizeSlaPolicy(input);
  for (const p of CRM_TICKET_PRIORITIES) {
    const targets = policy[p];
    if (!targets) {
      await db.prepare('DELETE FROM crm_ticket_slas WHERE user_id = ? AND priority = ?').run(workspaceId, p);
      continue;
    }
    await db
      .prepare(
        `INSERT INTO crm_ticket_slas (user_id, priority, response_minutes, close_minutes, updated_at)
         VALUES (?, ?, ?, ?, datetime('now'))
         ON CONFLICT (user_id, priority) DO UPDATE SET
           response_minutes = excluded.response_minutes, close_minutes = excluded.close_minutes, updated_at = excluded.updated_at`,
      )
      .run(workspaceId, p, targets.response, targets.close);
  }
  return policy;
}

function parseJson(v: string | null): unknown {
  try {
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
}

/** El horario laboral de los SLAs del workspace; null = el tiempo corre las 24 horas. */
export async function getTicketSlaHours(workspaceId: string, db: Db = getDb()): Promise<SlaBusinessHours | null> {
  const row = (await db.prepare('SELECT timezone, days, holidays FROM crm_ticket_sla_hours WHERE user_id = ?').get(workspaceId)) as
    | { timezone: string; days: string | null; holidays: string | null }
    | undefined;
  if (!row) return null;
  return sanitizeSlaHours({ timezone: row.timezone, days: parseJson(row.days), holidays: parseJson(row.holidays) });
}

/**
 * Guarda el horario laboral (null lo saca: vuelve a contar las 24 horas). Devuelve lo guardado,
 * o `false` si el horario no sirve (zona inválida, ningún día abierto o un día que cierra antes de abrir).
 */
export async function saveTicketSlaHours(workspaceId: string, input: unknown, db: Db = getDb()): Promise<SlaBusinessHours | null | false> {
  if (input === null || input === undefined) {
    await db.prepare('DELETE FROM crm_ticket_sla_hours WHERE user_id = ?').run(workspaceId);
    return null;
  }
  const hours = sanitizeSlaHours(input);
  if (!hours) return false;
  await db
    .prepare(
      `INSERT INTO crm_ticket_sla_hours (user_id, timezone, days, holidays, updated_at)
       VALUES (?, ?, ?, ?, datetime('now'))
       ON CONFLICT (user_id) DO UPDATE SET
         timezone = excluded.timezone, days = excluded.days, holidays = excluded.holidays, updated_at = excluded.updated_at`,
    )
    .run(workspaceId, hours.timezone, JSON.stringify(hours.days), JSON.stringify(hours.holidays));
  return hours;
}

/** Email o llamada que no es entrante: lo que cuenta como respuesta al ticket. */
const RESPONSE_ACTIVITY = `a.type IN ('email', 'call') AND COALESCE(a.direction, '') NOT IN ('in', 'inbound')`;

/** La primera respuesta de cada ticket (los que no tienen, no están en el mapa). */
export async function firstResponses(workspaceId: string, ticketIds: readonly string[], db: Db = getDb()): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < ticketIds.length; i += 200) {
    const ids = ticketIds.slice(i, i + 200);
    if (!ids.length) continue;
    const rows = (await db
      .prepare(
        `SELECT a.ticket_id AS id, MIN(a.created_at) AS at FROM crm_activities a
         WHERE a.user_id = ? AND a.ticket_id IN (${ids.map(() => '?').join(', ')}) AND ${RESPONSE_ACTIVITY}
         GROUP BY a.ticket_id`,
      )
      .all(workspaceId, ...ids)) as Array<{ id: string; at: string | null }>;
    for (const r of rows) if (r.at) out.set(r.id, r.at);
  }
  return out;
}

/**
 * El filtro "SLA" del listado en SQL (alias `t` para el ticket): tickets abiertos con una meta vencida
 * (`overdue`) o, sin ninguna vencida, con una a la que le queda una cuarta parte del plazo o menos
 * (`due_soon`). Sin política no trae nada. `nowDb` en la forma de la base (UTC).
 *
 * La fecha límite crece con la fecha de alta, así que cada plazo se vuelve un corte sobre `created_at`:
 * vencida si el ticket se creó antes de "ahora menos el plazo" (en tiempo laboral si hay horario) y
 * por vencer si se creó antes de "ahora menos tres cuartos del plazo".
 */
export function slaFilterSql(policy: SlaPolicy, filter: SlaFilter, nowDb: string): { sql: string; args: Array<string | number> } {
  const nowMs = dbTimeMs(nowDb);
  if (!Number.isFinite(nowMs)) return { sql: '0', args: [] };
  const cut = (goal: 'response' | 'close', share: number) => {
    const parts: string[] = [];
    const args: Array<string | number> = [];
    for (const p of CRM_TICKET_PRIORITIES) {
      const m = policy[p]?.[goal];
      if (m) {
        parts.push('WHEN ? THEN ?');
        args.push(p, toDbTime(subBusinessMs(nowMs, m * 60_000 * share, policy.hours)));
      }
    }
    return parts.length ? { sql: `julianday(CASE t.priority ${parts.join(' ')} ELSE NULL END)`, args } : null;
  };
  const created = 'julianday(t.created_at)';
  const noResponse = `NOT EXISTS (SELECT 1 FROM crm_activities a WHERE a.ticket_id = t.id AND a.user_id = t.user_id AND ${RESPONSE_ACTIVITY})`;
  // Cada meta abierta: el corte del plazo entero, el de tres cuartos y la condición para que siga abierta.
  const goals: Array<{ due: { sql: string; args: Array<string | number> }; soon: { sql: string; args: Array<string | number> }; open: string }> = [];
  for (const g of ['close', 'response'] as const) {
    const due = cut(g, 1);
    const soon = cut(g, 1 - SLA_DUE_SOON_SHARE);
    if (due && soon) goals.push({ due, soon, open: g === 'response' ? ` AND ${noResponse}` : '' });
  }
  if (!goals.length) return { sql: '0', args: [] };
  // Una prioridad sin esa meta da NULL en el CASE: el IS NOT NULL la vuelve falsa (y no NULL, que rompería el NOT).
  const overdue = goals.map((g) => ({ sql: `(${g.due.sql} IS NOT NULL AND ${created} < ${g.due.sql}${g.open})`, args: [...g.due.args, ...g.due.args] }));
  const soon = goals.map((g) => ({
    sql: `(${g.due.sql} IS NOT NULL AND ${created} >= ${g.due.sql} AND ${created} <= ${g.soon.sql}${g.open})`,
    args: [...g.due.args, ...g.due.args, ...g.soon.args],
  }));
  const any = (xs: typeof overdue) => ({ sql: `(${xs.map((x) => x.sql).join(' OR ')})`, args: xs.flatMap((x) => x.args) });
  const isOpen = 't.closed_at IS NULL';
  const o = any(overdue);
  if (filter === 'overdue') return { sql: `(${isOpen} AND ${o.sql})`, args: o.args };
  const s = any(soon);
  return { sql: `(${isOpen} AND ${s.sql} AND NOT ${o.sql})`, args: [...s.args, ...o.args] };
}
