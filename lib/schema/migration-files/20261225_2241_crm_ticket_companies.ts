import type { Migration } from '../migrations';

/**
 * CRM: varias empresas por ticket (lib/crm-ticket-companies.ts), como en HubSpot. `crm_tickets.company_id` sigue
 * siendo la empresa principal (la columna de la lista, los filtros y los workflows no cambian); esta tabla guarda
 * las demás empresas asociadas al ticket. Mismo modelo que crm_ticket_contacts.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261225_2241_crm_ticket_companies',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_ticket_companies (
      ticket_id TEXT NOT NULL,
      company_id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (ticket_id, company_id)
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_ticket_companies_company ON crm_ticket_companies(company_id)');
  },
} satisfies Migration;
