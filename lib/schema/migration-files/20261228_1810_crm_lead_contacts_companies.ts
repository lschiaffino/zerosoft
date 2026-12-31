import type { Migration } from '../migrations';

/**
 * CRM: varios contactos y varias empresas por lead (lib/crm-lead-assoc.ts), como en HubSpot.
 * `crm_leads.contact_id` y `crm_leads.company_id` siguen siendo el contacto y la empresa principales (las columnas
 * de la lista, los filtros y la conversión en deal no cambian); estas tablas guardan los demás. Mismo modelo que
 * crm_ticket_contacts y crm_ticket_companies.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261228_1810_crm_lead_contacts_companies',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_lead_contacts (
      lead_id TEXT NOT NULL,
      contact_id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (lead_id, contact_id)
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_lead_contacts_contact ON crm_lead_contacts(contact_id)');
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_lead_companies (
      lead_id TEXT NOT NULL,
      company_id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (lead_id, company_id)
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_lead_companies_company ON crm_lead_companies(company_id)');
  },
} satisfies Migration;
