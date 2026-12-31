/**
 * CRM: varios contactos por ticket, como en HubSpot (un ticket de soporte suele tener a quien lo abrió y a quienes
 * siguen el caso). `crm_tickets.contact_id` es el contacto principal; `crm_ticket_contacts` guarda los demás.
 * Agregar el primero lo deja como principal; quitar el principal asciende al más antiguo de los otros.
 * Server-only.
 */
import { getDb, type Db } from './db';
import { CrmRefError } from './crm-refs';
import { assertAssocLimit } from './crm-assoc-limits';
import { updateTicket } from './crm-tickets';
import { resolveRecipients } from './crm-email-recipients';
import { scopeAnd, type OwnerScope } from './crm-visibility';

export const TICKET_CONTACTS_MAX = 50;

export interface TicketContact {
  id: string;
  name: string;
  email: string;
  /** El contacto principal del ticket (el de la columna Contacto de la lista). */
  primary: boolean;
}

interface TicketRef {
  id: string;
  contact_id: string | null;
}

async function ticketRef(workspaceId: string, ticketId: string, db: Db): Promise<TicketRef | null> {
  return ((await db.prepare('SELECT id, contact_id FROM crm_tickets WHERE id = ? AND user_id = ?').get(ticketId, workspaceId)) as TicketRef | undefined) ?? null;
}

/**
 * Los contactos del ticket: el principal primero y después los demás, del más antiguo al más nuevo. Con `scope`,
 * solo los que la persona ve; `hidden` cuenta los que no (se muestran como registros privados, sin datos).
 */
export async function listTicketContacts(
  workspaceId: string,
  ticketId: string,
  scope?: OwnerScope,
  db: Db = getDb(),
): Promise<{ contacts: TicketContact[]; hidden: number }> {
  const ticket = await ticketRef(workspaceId, ticketId, db);
  if (!ticket) return { contacts: [], hidden: 0 };
  const visible = scopeAnd('c', scope);
  const sql = (extra: string) => `
    SELECT c.id, NULLIF(trim(c.first_name || ' ' || c.last_name), '') AS name, c.email, tc.created_at AS linked_at
    FROM crm_contacts c
    LEFT JOIN crm_ticket_contacts tc ON tc.contact_id = c.id AND tc.ticket_id = ? AND tc.user_id = ?
    WHERE c.user_id = ? AND (c.id = ? OR tc.ticket_id IS NOT NULL)${extra}`;
  const args = [ticketId, workspaceId, workspaceId, ticket.contact_id ?? ''];
  const rows = (await db.prepare(`${sql(visible.sql)} ORDER BY (c.id = ?) DESC, tc.created_at ASC, tc.rowid ASC`).all(...args, ...visible.args, ticket.contact_id ?? '')) as Array<{
    id: string;
    name: string | null;
    email: string | null;
  }>;
  let hidden = 0;
  if (visible.sql) {
    const all = (await db.prepare(`SELECT COUNT(*) AS n FROM (${sql('')})`).get(...args)) as { n: number };
    hidden = Math.max(0, Number(all.n) - rows.length);
  }
  return {
    contacts: rows.map((r) => ({ id: r.id, name: r.name || r.email || '', email: r.email ?? '', primary: r.id === ticket.contact_id })),
    hidden,
  };
}

/**
 * Asocia un contacto al ticket. Sin contacto principal, queda como principal; si ya está asociado no cambia nada.
 * Devuelve null si el ticket no existe. Quien llama ya revisó que la persona ve el ticket y el contacto.
 */
export async function addTicketContact(workspaceId: string, ticketId: string, contactId: string, db: Db = getDb()): Promise<{ added: boolean; primary: boolean } | null> {
  const ticket = await ticketRef(workspaceId, ticketId, db);
  if (!ticket) return null;
  if (!(await db.prepare('SELECT 1 FROM crm_contacts WHERE id = ? AND user_id = ?').get(contactId, workspaceId))) throw new CrmRefError('invalid_contact');
  if (ticket.contact_id === contactId) return { added: false, primary: true };
  // Un vínculo nuevo respeta los límites por par de Ajustes › Datos (lib/crm-assoc-limits.ts).
  if (!(await db.prepare('SELECT 1 FROM crm_ticket_contacts WHERE ticket_id = ? AND contact_id = ? AND user_id = ?').get(ticketId, contactId, workspaceId))) {
    await assertAssocLimit(workspaceId, { type: 'ticket', id: ticketId }, { type: 'contact', id: contactId }, db);
  }
  if (!ticket.contact_id) {
    // Pasa por updateTicket: los workflows de tickets ven el cambio de contacto.
    await db.prepare('DELETE FROM crm_ticket_contacts WHERE ticket_id = ? AND contact_id = ? AND user_id = ?').run(ticketId, contactId, workspaceId);
    await updateTicket(workspaceId, ticketId, { contactId }, db);
    return { added: true, primary: true };
  }
  const count = (await db.prepare('SELECT COUNT(*) AS n FROM crm_ticket_contacts WHERE ticket_id = ? AND user_id = ?').get(ticketId, workspaceId)) as { n: number };
  if (Number(count.n) + 1 >= TICKET_CONTACTS_MAX) throw new CrmRefError('too_many_contacts');
  const res = await db
    .prepare('INSERT INTO crm_ticket_contacts (ticket_id, contact_id, user_id) VALUES (?, ?, ?) ON CONFLICT(ticket_id, contact_id) DO NOTHING')
    .run(ticketId, contactId, workspaceId);
  return { added: Number(res.changes ?? 0) > 0, primary: false };
}

/**
 * Quita un contacto del ticket. Si era el principal, asciende el más antiguo de los demás (o el ticket queda sin
 * contacto). Devuelve si había algo que quitar; null si el ticket no existe.
 */
export async function removeTicketContact(workspaceId: string, ticketId: string, contactId: string, db: Db = getDb()): Promise<boolean | null> {
  const ticket = await ticketRef(workspaceId, ticketId, db);
  if (!ticket) return null;
  if (ticket.contact_id !== contactId) {
    const res = await db.prepare('DELETE FROM crm_ticket_contacts WHERE ticket_id = ? AND contact_id = ? AND user_id = ?').run(ticketId, contactId, workspaceId);
    return Number(res.changes ?? 0) > 0;
  }
  const next = (await db
    .prepare(
      `SELECT tc.contact_id FROM crm_ticket_contacts tc JOIN crm_contacts c ON c.id = tc.contact_id AND c.user_id = tc.user_id
       WHERE tc.ticket_id = ? AND tc.user_id = ? ORDER BY tc.created_at ASC, tc.rowid ASC LIMIT 1`,
    )
    .get(ticketId, workspaceId)) as { contact_id: string } | undefined;
  if (next) await db.prepare('DELETE FROM crm_ticket_contacts WHERE ticket_id = ? AND contact_id = ? AND user_id = ?').run(ticketId, next.contact_id, workspaceId);
  await updateTicket(workspaceId, ticketId, { contactId: next?.contact_id ?? null }, db);
  return true;
}

/**
 * Deja como principal a un contacto que ya está asociado al ticket; el que era principal pasa a ser uno de los
 * demás. Devuelve false si ese contacto no está asociado; null si el ticket no existe.
 */
export async function setPrimaryTicketContact(workspaceId: string, ticketId: string, contactId: string, db: Db = getDb()): Promise<boolean | null> {
  const ticket = await ticketRef(workspaceId, ticketId, db);
  if (!ticket) return null;
  if (ticket.contact_id === contactId) return true;
  const res = await db.prepare('DELETE FROM crm_ticket_contacts WHERE ticket_id = ? AND contact_id = ? AND user_id = ?').run(ticketId, contactId, workspaceId);
  if (!Number(res.changes ?? 0)) return false;
  if (ticket.contact_id) {
    await db
      .prepare('INSERT INTO crm_ticket_contacts (ticket_id, contact_id, user_id) VALUES (?, ?, ?) ON CONFLICT(ticket_id, contact_id) DO NOTHING')
      .run(ticketId, ticket.contact_id, workspaceId);
  }
  await updateTicket(workspaceId, ticketId, { contactId }, db);
  return true;
}

/**
 * A cuál de los contactos del ticket se le registra un email que sale desde el ticket: el primero de Para que es
 * uno de sus contactos (por dirección); si ninguno lo es, el principal. Solo entre los que ve quien envía.
 * null: el ticket no tiene un contacto que esa persona vea.
 */
export async function ticketEmailContact(workspaceId: string, ticketId: string, to: string, scope?: OwnerScope, db: Db = getDb()): Promise<string | null> {
  const { contacts } = await listTicketContacts(workspaceId, ticketId, scope, db);
  if (!contacts.length) return null;
  const who = resolveRecipients({ to });
  const addresses = who.ok ? who.to.map((a) => a.toLowerCase()) : [];
  for (const address of addresses) {
    const match = contacts.find((c) => c.email.trim().toLowerCase() === address);
    if (match) return match.id;
  }
  return (contacts.find((c) => c.primary) ?? contacts[0]).id;
}
