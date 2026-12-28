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
 * CRM: propiedades de fábrica de empresa que HubSpot trae y acá iban como
 * propias (lib/crm-company-props.ts): facturación anual (número, NULL = sin
 * valor), tipo ('' | prospect | partner | reseller | vendor | other),
 * dirección, estado o región, código postal y zona horaria (IANA, '' = sin
 * elegir). Aditiva e idempotente (addColumn tolera correr dos veces y en
 * paralelo).
 *
 * El sync de dos vías con HubSpot también las lleva: el trigger que encola una
 * empresa cambiada mira una lista fija de columnas
 * (20261121_1947_crm_hubspot_outbound) y se vuelve a crear con las nuevas, en
 * una sola transacción. Si ya mira time_zone no hace nada.
 */
const COLS =
  'name, domain, industry, employees, phone, website, city, country, lifecycle_stage, owner_id, custom, annual_revenue, company_type, street_address, state, postal_code, time_zone';

const WRITING = "EXISTS (SELECT 1 FROM crm_hubspot_outbound o WHERE o.user_id = NEW.user_id AND o.mode = 'on')";

const ENQUEUE = `INSERT INTO crm_hubspot_outbox (user_id, object, record_id, to_object, to_id, version, attempts, next_at, code, state, queued_at)
    VALUES (NEW.user_id, 'company', NEW.id, '', '', lower(hex(randomblob(8))), 0, '', '', 'pending', datetime('now'))
    ON CONFLICT(user_id, object, record_id, to_object, to_id) DO UPDATE SET version = excluded.version, attempts = 0, next_at = '', code = '', state = 'pending', queued_at = excluded.queued_at;`;

export default {
  id: '20261213_1139_crm_company_default_props',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE crm_companies ADD COLUMN annual_revenue REAL');
    for (const col of ['company_type', 'street_address', 'state', 'postal_code', 'time_zone']) {
      await addColumn(c, `ALTER TABLE crm_companies ADD COLUMN ${col} TEXT NOT NULL DEFAULT ''`);
    }
    const outbox = await c.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'crm_hubspot_outbox'");
    if (!outbox.rows.length) return;
    const current = String((await c.execute("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'trg_crm_companies_hs_out_upd'")).rows[0]?.sql ?? '');
    if (current.includes('time_zone')) return;
    await c.batch(
      [
        'DROP TRIGGER IF EXISTS trg_crm_companies_hs_out_upd',
        `CREATE TRIGGER IF NOT EXISTS trg_crm_companies_hs_out_upd AFTER UPDATE OF ${COLS} ON crm_companies WHEN ${WRITING} BEGIN
        ${ENQUEUE}
      END`,
      ],
      'write',
    );
  },
} satisfies Migration;
