import type { Migration } from '../migrations';

/**
 * CRM: lógica condicional de propiedades (HubSpot "conditional property
 * logic"). Cada fila dice que la propiedad propia `dependent` del objeto
 * `entity` se muestra solo cuando la propiedad `controller` (desplegable,
 * casillas múltiples o sí/no) tiene alguno de `controller_values`.
 * `dependent_options` (JSON string[] o NULL = todas) limita las opciones que
 * ofrece la dependiente cuando esa regla se cumple. Las propiedades van por
 * nombre (la clave del JSON `custom` del registro). Ver
 * lib/crm-property-conditions.ts.
 *
 * Idempotente: CREATE ... IF NOT EXISTS.
 */
export default {
  id: '20261210_0340_crm_property_conditions',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_property_conditions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      entity TEXT NOT NULL,
      controller TEXT NOT NULL,
      controller_values TEXT NOT NULL DEFAULT '[]',
      dependent TEXT NOT NULL,
      dependent_options TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_property_conditions_entity ON crm_property_conditions(user_id, entity)');
  },
} satisfies Migration;
