/**
 * CRM tickets: SLAs por prioridad (lib/crm-ticket-sla-shared.ts). Server-only.
 *
 * La política vive en crm_ticket_slas (una fila por prioridad). La primera
 * respuesta de un ticket es el primer email o la primera llamada que no es
 * entrante en su timeline.
 */
import { getDb, type Db } from './db';
import { CRM_TICKET_PRIORITIES, type CrmTicketPriority } from './crm-tickets-shared';
import { SLA_DUE_SOON_SHARE, type SlaFilter, type SlaPolicy, sanitizeSlaPolicy } from './crm-ticket-sla-shared';

export * from './crm-ticket-sla-shared';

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
  return out;
}

/** Guarda la política entera (lo que no viene queda sin meta). Devuelve lo guardado. */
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
 */
export function slaFilterSql(policy: SlaPolicy, filter: SlaFilter, nowDb: string): { sql: string; args: Array<string | number> } {
  const pick = (goal: 'response' | 'close') => {
    const parts: string[] = [];
    const args: Array<string | number> = [];
    for (const p of CRM_TICKET_PRIORITIES) {
      const m = policy[p]?.[goal];
      if (m) {
        parts.push('WHEN ? THEN ?');
        args.push(p, m);
      }
    }
    return parts.length ? { sql: `(CASE t.priority ${parts.join(' ')} ELSE NULL END)`, args } : null;
  };
  const response = pick('response');
  const close = pick('close');
  if (!response && !close) return { sql: '0', args: [] };
  const elapsed = `((julianday(?) - julianday(t.created_at)) * 1440)`;
  const noResponse = `NOT EXISTS (SELECT 1 FROM crm_activities a WHERE a.ticket_id = t.id AND a.user_id = t.user_id AND ${RESPONSE_ACTIVITY})`;
  // Cada meta abierta: (minutos de la meta, condición extra para que siga abierta).
  const goals = [
    ...(close ? [{ m: close, open: '' }] : []),
    ...(response ? [{ m: response, open: ` AND ${noResponse}` }] : []),
  ];
  const overdue = goals.map((g) => ({ sql: `(${g.m.sql} IS NOT NULL AND ${elapsed} > ${g.m.sql}${g.open})`, args: [...g.m.args, nowDb, ...g.m.args] }));
  const soon = goals.map((g) => ({
    sql: `(${g.m.sql} IS NOT NULL AND ${elapsed} <= ${g.m.sql} AND ${elapsed} >= ${g.m.sql} * ${1 - SLA_DUE_SOON_SHARE}${g.open})`,
    args: [...g.m.args, nowDb, ...g.m.args, nowDb, ...g.m.args],
  }));
  const any = (xs: typeof overdue) => ({ sql: `(${xs.map((x) => x.sql).join(' OR ')})`, args: xs.flatMap((x) => x.args) });
  const isOpen = 't.closed_at IS NULL';
  if (filter === 'overdue') {
    const o = any(overdue);
    return { sql: `(${isOpen} AND ${o.sql})`, args: o.args };
  }
  const o = any(overdue);
  const s = any(soon);
  return { sql: `(${isOpen} AND ${s.sql} AND NOT ${o.sql})`, args: [...s.args, ...o.args] };
}
