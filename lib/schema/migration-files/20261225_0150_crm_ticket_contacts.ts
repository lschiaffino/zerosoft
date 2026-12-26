import type { Migration } from '../migrations';

/**
 * CRM: varios contactos por ticket (lib/crm-ticket-contacts.ts), como en HubSpot. `crm_tickets.contact_id` sigue
 * siendo el contacto principal (la columna de la lista, los filtros y los workflows no cambian); esta tabla guarda
 * los demás contactos asociados al ticket.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261225_0150_crm_ticket_contacts',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_ticket_contacts (
      ticket_id TEXT NOT NULL,
      contact_id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (ticket_id, contact_id)
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_ticket_contacts_contact ON crm_ticket_contacts(contact_id)');
  },
} satisfies Migration;
