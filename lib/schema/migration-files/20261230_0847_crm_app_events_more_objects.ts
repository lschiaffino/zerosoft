import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

/**
 * CRM: eventos de apps (lib/crm-app-events.ts) también en leads, tickets y registros de objetos propios, como
 * los timeline events de HubSpot, que van en cualquier objeto. Una columna más por objeto en crm_app_events,
 * en cascada: la papelera (lib/crm-trash.ts) guarda los eventos en el snapshot del registro por esa FK y los
 * devuelve al restaurarlo, igual que en contactos, empresas y deals.
 *
 * Aditiva e idempotente (addColumn tolera correr dos veces y en paralelo; los índices van con IF NOT EXISTS).
 */
export default {
  id: '20261230_0847_crm_app_events_more_objects',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE crm_app_events ADD COLUMN lead_id TEXT REFERENCES crm_leads(id) ON DELETE CASCADE');
    await addColumn(c, 'ALTER TABLE crm_app_events ADD COLUMN ticket_id TEXT REFERENCES crm_tickets(id) ON DELETE CASCADE');
    await addColumn(c, 'ALTER TABLE crm_app_events ADD COLUMN object_record_id TEXT REFERENCES crm_object_records(id) ON DELETE CASCADE');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_app_events_lead ON crm_app_events(lead_id, occurred_at) WHERE lead_id IS NOT NULL');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_app_events_ticket ON crm_app_events(ticket_id, occurred_at) WHERE ticket_id IS NOT NULL');
    await c.execute(
      'CREATE INDEX IF NOT EXISTS idx_crm_app_events_object_record ON crm_app_events(object_record_id, occurred_at) WHERE object_record_id IS NOT NULL',
    );
  },
} satisfies Migration;
