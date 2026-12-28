import type { Migration } from '../migrations';

/**
 * CRM: listas de empresas y de deals (como los segmentos de HubSpot).
 *
 * - crm_list_records: miembros de las listas estáticas de empresas y deals
 *   (crm_lists.entity = 'companies' | 'deals'). Las de contactos siguen en
 *   crm_list_members. record_id no lleva FOREIGN KEY porque apunta a dos
 *   tablas; los triggers lo limpian cuando se borra la empresa o el deal (la
 *   papelera guarda antes esas filas en el snapshot y las vuelve a poner al
 *   restaurar).
 *
 * Solo agrega. Idempotente y segura en paralelo (IF NOT EXISTS).
 */
export default {
  id: '20261215_1407_crm_list_records',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_list_records (
      list_id TEXT NOT NULL REFERENCES crm_lists(id) ON DELETE CASCADE,
      record_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (list_id, record_id)
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_list_records_record ON crm_list_records(record_id)');
    await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_crm_companies_del_list_records AFTER DELETE ON crm_companies BEGIN
      DELETE FROM crm_list_records WHERE record_id = OLD.id;
    END`);
    await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_crm_deals_del_list_records AFTER DELETE ON crm_deals BEGIN
      DELETE FROM crm_list_records WHERE record_id = OLD.id;
    END`);
  },
} satisfies Migration;
