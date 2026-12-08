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
 * CRM: historial de importaciones CSV (lib/crm-import-history.ts), como el de
 * HubSpot. crm_imports suma quién importó (la persona, no el owner del
 * workspace), el archivo, el modo, los encabezados y las filas originales con
 * error (para el archivo de errores) y cuándo y quién la deshizo.
 * crm_import_records guarda qué registros creó cada importación (también las
 * empresas y contactos que se crearon por asociación): deshacer borra esos y
 * no los actualizados. Sin FK al registro a propósito: la papelera sigue las
 * FKs para armar su snapshot y esta tabla no tiene que viajar con él.
 *
 * Idempotente (IF NOT EXISTS, addColumn).
 */
export default {
  id: '20261208_1609_crm_import_history',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_imports ADD COLUMN actor_id TEXT NOT NULL DEFAULT ''");
    await addColumn(c, "ALTER TABLE crm_imports ADD COLUMN file_name TEXT NOT NULL DEFAULT ''");
    await addColumn(c, "ALTER TABLE crm_imports ADD COLUMN mode TEXT NOT NULL DEFAULT ''");
    await addColumn(c, "ALTER TABLE crm_imports ADD COLUMN headers TEXT NOT NULL DEFAULT '[]'");
    await addColumn(c, "ALTER TABLE crm_imports ADD COLUMN error_rows TEXT NOT NULL DEFAULT '[]'");
    await addColumn(c, "ALTER TABLE crm_imports ADD COLUMN undone_at TEXT");
    await addColumn(c, "ALTER TABLE crm_imports ADD COLUMN undone_by TEXT NOT NULL DEFAULT ''");
    await addColumn(c, 'ALTER TABLE crm_imports ADD COLUMN undone_count INTEGER NOT NULL DEFAULT 0');
    await c.executeMultiple(`
      CREATE INDEX IF NOT EXISTS idx_crm_imports_user ON crm_imports(user_id, created_at);
      CREATE TABLE IF NOT EXISTS crm_import_records (
        import_id TEXT NOT NULL REFERENCES crm_imports(id) ON DELETE CASCADE,
        entity TEXT NOT NULL,
        record_id TEXT NOT NULL,
        PRIMARY KEY (import_id, entity, record_id)
      );
    `);
  },
} satisfies Migration;
