import type { Migration } from '../migrations';

/**
 * CRM: propiedades archivadas (como el archivo de propiedades de HubSpot).
 *
 * - crm_custom_fields_archived: una fila por propiedad archivada, con la
 *   definición completa (`row`, JSON de la fila de crm_custom_fields), sus
 *   permisos por campo (`perms`) y sus reglas de lógica condicional
 *   (`conditions`). Los valores siguen en el `custom` de cada registro, así
 *   que restaurar la propiedad los vuelve a mostrar (lib/crm-property-archive.ts).
 *
 * Solo agrega. Idempotente y segura en paralelo (IF NOT EXISTS).
 */
export default {
  id: '20261218_0057_crm_archived_properties',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_custom_fields_archived (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      entity TEXT NOT NULL,
      name TEXT NOT NULL,
      label TEXT NOT NULL,
      type TEXT NOT NULL,
      row TEXT NOT NULL,
      perms TEXT NOT NULL DEFAULT '[]',
      conditions TEXT NOT NULL DEFAULT '[]',
      archived_by TEXT NOT NULL DEFAULT '',
      archived_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_custom_fields_archived_ws ON crm_custom_fields_archived(user_id, archived_at DESC)');
  },
} satisfies Migration;
