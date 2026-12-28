import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

async function addColumn(client: Client, sql: string): Promise<void> {
  try {
    await client.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

/**
 * CRM: propiedades de cálculo y de rollup (lib/crm-calc-shared.ts).
 *
 * - crm_custom_fields.calc: la fórmula en JSON ('' = propiedad común).
 * - crm_calc_state: una fila por workspace que tiene propiedades calculadas.
 *   `version` sube con cada cambio; `done` es la última versión ya
 *   recalculada (al día si son iguales). lib/crm-calc.ts la crea al guardar
 *   la primera y la borra con la última.
 * - Triggers: cualquier alta, cambio o borrado de un contacto, empresa o
 *   deal, de sus asociaciones, de si una etapa es ganada o perdida y de los
 *   tipos de cambio sube la versión (un UPDATE por clave primaria: en un
 *   workspace sin propiedades calculadas no hay fila y no hace nada). Así lo
 *   que entra por la app, la API, un import, un workflow o el sync con
 *   HubSpot se recalcula igual. Los triggers no nombran crm_custom_fields:
 *   una migración futura que la reconstruya no choca con ellos.
 * Idempotente (IF NOT EXISTS, addColumn).
 */
const MARK = (ws: string) => `UPDATE crm_calc_state SET version = version + 1 WHERE user_id = ${ws};`;

const DEAL_WS = (dealId: string) => `(SELECT zd.user_id FROM crm_deals zd WHERE zd.id = ${dealId})`;

const TRIGGERS: Array<[string, string]> = [];
for (const table of ['crm_contacts', 'crm_companies', 'crm_deals']) {
  TRIGGERS.push(
    [`trg_${table}_calc_ins`, `AFTER INSERT ON ${table} BEGIN ${MARK('NEW.user_id')} END`],
    [`trg_${table}_calc_upd`, `AFTER UPDATE ON ${table} BEGIN ${MARK('NEW.user_id')} END`],
    [`trg_${table}_calc_del`, `AFTER DELETE ON ${table} BEGIN ${MARK('OLD.user_id')} END`],
  );
}
for (const table of ['crm_contact_companies', 'crm_deal_companies']) {
  TRIGGERS.push(
    [`trg_${table}_calc_ins`, `AFTER INSERT ON ${table} BEGIN ${MARK('NEW.user_id')} END`],
    [`trg_${table}_calc_upd`, `AFTER UPDATE ON ${table} BEGIN ${MARK('NEW.user_id')} END`],
    [`trg_${table}_calc_del`, `AFTER DELETE ON ${table} BEGIN ${MARK('OLD.user_id')} END`],
  );
}
TRIGGERS.push(
  ['trg_crm_deal_contacts_calc_ins', `AFTER INSERT ON crm_deal_contacts BEGIN ${MARK(DEAL_WS('NEW.deal_id'))} END`],
  ['trg_crm_deal_contacts_calc_upd', `AFTER UPDATE ON crm_deal_contacts BEGIN ${MARK(DEAL_WS('NEW.deal_id'))} END`],
  ['trg_crm_deal_contacts_calc_del', `AFTER DELETE ON crm_deal_contacts BEGIN ${MARK(DEAL_WS('OLD.deal_id'))} END`],
  [
    'trg_crm_stages_calc_upd',
    `AFTER UPDATE OF is_won, is_lost ON crm_stages BEGIN ${MARK('(SELECT zp.user_id FROM crm_pipelines zp WHERE zp.id = NEW.pipeline_id)')} END`,
  ],
  ['trg_crm_exchange_rates_calc_ins', `AFTER INSERT ON crm_exchange_rates BEGIN ${MARK('NEW.user_id')} END`],
  ['trg_crm_exchange_rates_calc_upd', `AFTER UPDATE ON crm_exchange_rates BEGIN ${MARK('NEW.user_id')} END`],
  ['trg_crm_exchange_rates_calc_del', `AFTER DELETE ON crm_exchange_rates BEGIN ${MARK('OLD.user_id')} END`],
  ['trg_crm_settings_calc_upd', `AFTER UPDATE OF base_currency ON crm_settings BEGIN ${MARK('NEW.user_id')} END`],
);

export default {
  id: '20261211_1441_crm_calculated_properties',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_custom_fields ADD COLUMN calc TEXT NOT NULL DEFAULT ''");
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_calc_state (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      version INTEGER NOT NULL DEFAULT 1,
      done INTEGER NOT NULL DEFAULT 0,
      refreshed_at TEXT
    )`);
    // Rollups sobre deals de un contacto: la tabla solo tenía índice por deal.
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_deal_contacts_contact ON crm_deal_contacts(contact_id)');
    for (const [name, body] of TRIGGERS) await c.execute(`CREATE TRIGGER IF NOT EXISTS ${name} ${body}`);
  },
} satisfies Migration;
