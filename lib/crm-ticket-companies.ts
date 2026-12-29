/**
 * CRM: varias empresas por ticket, como en HubSpot (un caso que toca a un cliente y a su proveedor, o a una casa
 * matriz y una sucursal). `crm_tickets.company_id` es la empresa principal; `crm_ticket_companies` guarda las demás.
 * Agregar la primera la deja como principal; quitar la principal asciende a la más antigua de las otras.
 * Mismo modelo que los contactos del ticket (lib/crm-ticket-contacts.ts). Server-only.
 */
import { getDb, type Db } from './db';
import { CrmRefError } from './crm-refs';
import { assertAssocLimit } from './crm-assoc-limits';
import { updateTicket } from './crm-tickets';
import { scopeAnd, type OwnerScope } from './crm-visibility';

export const TICKET_COMPANIES_MAX = 50;

export interface TicketCompany {
  id: string;
  name: string;
  domain: string;
  /** La empresa principal del ticket (la de la columna Empresa de la lista). */
  primary: boolean;
}

interface TicketRef {
  id: string;
  company_id: string | null;
}

async function ticketRef(workspaceId: string, ticketId: string, db: Db): Promise<TicketRef | null> {
  return ((await db.prepare('SELECT id, company_id FROM crm_tickets WHERE id = ? AND user_id = ?').get(ticketId, workspaceId)) as TicketRef | undefined) ?? null;
}

/**
 * Las empresas del ticket: la principal primero y después las demás, de la más antigua a la más nueva. Con `scope`,
 * solo las que la persona ve; `hidden` cuenta las que no (se muestran como registros privados, sin datos).
 */
export async function listTicketCompanies(
  workspaceId: string,
  ticketId: string,
  scope?: OwnerScope,
  db: Db = getDb(),
): Promise<{ companies: TicketCompany[]; hidden: number }> {
  const ticket = await ticketRef(workspaceId, ticketId, db);
  if (!ticket) return { companies: [], hidden: 0 };
  const visible = scopeAnd('c', scope);
  const sql = (extra: string) => `
    SELECT c.id, c.name, c.domain, tc.created_at AS linked_at
    FROM crm_companies c
    LEFT JOIN crm_ticket_companies tc ON tc.company_id = c.id AND tc.ticket_id = ? AND tc.user_id = ?
    WHERE c.user_id = ? AND (c.id = ? OR tc.ticket_id IS NOT NULL)${extra}`;
  const args = [ticketId, workspaceId, workspaceId, ticket.company_id ?? ''];
  const rows = (await db.prepare(`${sql(visible.sql)} ORDER BY (c.id = ?) DESC, tc.created_at ASC, tc.rowid ASC`).all(...args, ...visible.args, ticket.company_id ?? '')) as Array<{
    id: string;
    name: string | null;
    domain: string | null;
  }>;
  let hidden = 0;
  if (visible.sql) {
    const all = (await db.prepare(`SELECT COUNT(*) AS n FROM (${sql('')})`).get(...args)) as { n: number };
    hidden = Math.max(0, Number(all.n) - rows.length);
  }
  return {
    companies: rows.map((r) => ({ id: r.id, name: r.name || r.domain || '', domain: r.domain ?? '', primary: r.id === ticket.company_id })),
    hidden,
  };
}

/**
 * Asocia una empresa al ticket. Sin empresa principal, queda como principal; si ya está asociada no cambia nada.
 * Devuelve null si el ticket no existe. Quien llama ya revisó que la persona ve el ticket y la empresa.
 */
export async function addTicketCompany(workspaceId: string, ticketId: string, companyId: string, db: Db = getDb()): Promise<{ added: boolean; primary: boolean } | null> {
  const ticket = await ticketRef(workspaceId, ticketId, db);
  if (!ticket) return null;
  if (!(await db.prepare('SELECT 1 FROM crm_companies WHERE id = ? AND user_id = ?').get(companyId, workspaceId))) throw new CrmRefError('invalid_company');
  if (ticket.company_id === companyId) return { added: false, primary: true };
  // Un vínculo nuevo respeta los límites por par de Ajustes › Datos (lib/crm-assoc-limits.ts).
  if (!(await db.prepare('SELECT 1 FROM crm_ticket_companies WHERE ticket_id = ? AND company_id = ? AND user_id = ?').get(ticketId, companyId, workspaceId))) {
    await assertAssocLimit(workspaceId, { type: 'ticket', id: ticketId }, { type: 'company', id: companyId }, db);
  }
  if (!ticket.company_id) {
    // Pasa por updateTicket: los workflows de tickets ven el cambio de empresa.
    await db.prepare('DELETE FROM crm_ticket_companies WHERE ticket_id = ? AND company_id = ? AND user_id = ?').run(ticketId, companyId, workspaceId);
    await updateTicket(workspaceId, ticketId, { companyId }, db);
    return { added: true, primary: true };
  }
  const count = (await db.prepare('SELECT COUNT(*) AS n FROM crm_ticket_companies WHERE ticket_id = ? AND user_id = ?').get(ticketId, workspaceId)) as { n: number };
  if (Number(count.n) + 1 >= TICKET_COMPANIES_MAX) throw new CrmRefError('too_many_companies');
  const res = await db
    .prepare('INSERT INTO crm_ticket_companies (ticket_id, company_id, user_id) VALUES (?, ?, ?) ON CONFLICT(ticket_id, company_id) DO NOTHING')
    .run(ticketId, companyId, workspaceId);
  return { added: Number(res.changes ?? 0) > 0, primary: false };
}

/**
 * Quita una empresa del ticket. Si era la principal, asciende la más antigua de las demás (o el ticket queda sin
 * empresa). Devuelve si había algo que quitar; null si el ticket no existe.
 */
export async function removeTicketCompany(workspaceId: string, ticketId: string, companyId: string, db: Db = getDb()): Promise<boolean | null> {
  const ticket = await ticketRef(workspaceId, ticketId, db);
  if (!ticket) return null;
  if (ticket.company_id !== companyId) {
    const res = await db.prepare('DELETE FROM crm_ticket_companies WHERE ticket_id = ? AND company_id = ? AND user_id = ?').run(ticketId, companyId, workspaceId);
    return Number(res.changes ?? 0) > 0;
  }
  const next = (await db
    .prepare(
      `SELECT tc.company_id FROM crm_ticket_companies tc JOIN crm_companies c ON c.id = tc.company_id AND c.user_id = tc.user_id
       WHERE tc.ticket_id = ? AND tc.user_id = ? ORDER BY tc.created_at ASC, tc.rowid ASC LIMIT 1`,
    )
    .get(ticketId, workspaceId)) as { company_id: string } | undefined;
  if (next) await db.prepare('DELETE FROM crm_ticket_companies WHERE ticket_id = ? AND company_id = ? AND user_id = ?').run(ticketId, next.company_id, workspaceId);
  await updateTicket(workspaceId, ticketId, { companyId: next?.company_id ?? null }, db);
  return true;
}

/**
 * Deja como principal a una empresa que ya está asociada al ticket; la que era principal pasa a ser una de las
 * demás. Devuelve false si esa empresa no está asociada; null si el ticket no existe.
 */
export async function setPrimaryTicketCompany(workspaceId: string, ticketId: string, companyId: string, db: Db = getDb()): Promise<boolean | null> {
  const ticket = await ticketRef(workspaceId, ticketId, db);
  if (!ticket) return null;
  if (ticket.company_id === companyId) return true;
  const res = await db.prepare('DELETE FROM crm_ticket_companies WHERE ticket_id = ? AND company_id = ? AND user_id = ?').run(ticketId, companyId, workspaceId);
  if (!Number(res.changes ?? 0)) return false;
  if (ticket.company_id) {
    await db
      .prepare('INSERT INTO crm_ticket_companies (ticket_id, company_id, user_id) VALUES (?, ?, ?) ON CONFLICT(ticket_id, company_id) DO NOTHING')
      .run(ticketId, ticket.company_id, workspaceId);
  }
  await updateTicket(workspaceId, ticketId, { companyId }, db);
  return true;
}
