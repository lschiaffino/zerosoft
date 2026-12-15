import type { Migration } from '../migrations';

/**
 * CRM: eventos de apps en el timeline (como los timeline events de HubSpot). Un sistema propio o una
 * integración los escribe por la API (POST /api/v1/crm/timeline-events) en un contacto, una empresa o
 * un deal, y la ficha los muestra en el timeline con el nombre de la app.
 *
 * Cada evento cuelga de un solo registro (una de las tres columnas). Las FK con ON DELETE CASCADE hacen
 * que la papelera (lib/crm-trash.ts) los guarde en el snapshot del registro y los devuelva al
 * restaurarlo. external_id (opcional) es el id del evento en la app: con él, mandar el mismo evento otra
 * vez lo actualiza en vez de duplicarlo.
 *
 * Tabla nueva: no toca datos. Idempotente (IF NOT EXISTS).
 */
export default {
  id: '20261215_0225_crm_app_events',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_app_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      contact_id TEXT REFERENCES crm_contacts(id) ON DELETE CASCADE,
      company_id TEXT REFERENCES crm_companies(id) ON DELETE CASCADE,
      deal_id TEXT REFERENCES crm_deals(id) ON DELETE CASCADE,
      app TEXT NOT NULL,
      event_type TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL DEFAULT '[]',
      external_id TEXT,
      occurred_at TEXT NOT NULL,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_app_events_contact ON crm_app_events(contact_id, occurred_at) WHERE contact_id IS NOT NULL');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_app_events_company ON crm_app_events(company_id, occurred_at) WHERE company_id IS NOT NULL');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_app_events_deal ON crm_app_events(deal_id, occurred_at) WHERE deal_id IS NOT NULL');
    await c.execute(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_app_events_external ON crm_app_events(user_id, app, external_id) WHERE external_id IS NOT NULL',
    );
  },
} satisfies Migration;
