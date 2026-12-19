import type { Migration } from '../migrations';
import { ACTIVITY_DATE_TRIGGERS, activityDateTriggersSql, activityLinkDateTriggersSql } from '../../crm-activity-dates';

/**
 * CRM: una actividad asociada a varios registros de cada tipo (lib/crm-activity-links.ts), como en HubSpot.
 * crm_activities sigue guardando el contacto, la empresa y el deal principales (contact_id, company_id,
 * deal_id); acá van los demás. Los triggers de fechas de actividad (lib/crm-activity-dates.ts) se recrean en la
 * versión 3, que también cuenta los registros extra, y se suman los de crm_activity_links. Sin backfill: la tabla
 * nace vacía. Idempotente (IF NOT EXISTS).
 */
export default {
  id: '20261219_1201_crm_activity_links',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_activity_links (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      activity_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('contact', 'company', 'deal')),
      record_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (activity_id, kind, record_id)
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_activity_links_record ON crm_activity_links(user_id, kind, record_id)');
    for (const name of ACTIVITY_DATE_TRIGGERS) await c.execute(`DROP TRIGGER IF EXISTS ${name}`);
    await c.executeMultiple(activityDateTriggersSql(3));
    await c.executeMultiple(activityLinkDateTriggersSql());
  },
} satisfies Migration;
