import type { Migration } from '../migrations';

/**
 * CRM, bloque C6: nombres propios de las propiedades de fábrica (como "Edit
 * property" de HubSpot): un workspace llama "Customer stage" al Lifecycle
 * stage de sus contactos, por ejemplo. Una fila por propiedad renombrada; sin
 * fila, el nombre traducido de siempre. Idempotente (IF NOT EXISTS).
 */
export default {
  id: '20261129_0419_crm_property_labels',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS crm_property_labels (
        user_id TEXT NOT NULL,
        entity TEXT NOT NULL,
        property TEXT NOT NULL,
        label TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (user_id, entity, property)
      )
    `);
  },
} satisfies Migration;
