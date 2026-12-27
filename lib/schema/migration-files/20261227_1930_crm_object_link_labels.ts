import type { Migration } from '../migrations';

/**
 * CRM: etiquetas en las asociaciones de los registros de objetos propios, como
 * los labels de HubSpot ("Dueño", "Conductor" entre un vehículo y un contacto).
 *
 * - `labels`: lista JSON con las etiquetas del vínculo ('' = ninguna). Cada una
 *   se guarda como `custom:<id>` de crm_association_labels, con el par
 *   `object:<id del objeto>` (lib/crm-assoc-labels.ts).
 *
 * Solo agrega una columna. Idempotente y segura en paralelo.
 */
export default {
  id: '20261227_1930_crm_object_link_labels',
  up: async (c) => {
    try {
      await c.execute("ALTER TABLE crm_object_links ADD COLUMN labels TEXT NOT NULL DEFAULT ''");
    } catch (err) {
      if (!/duplicate column/i.test(String(err))) throw err;
    }
  },
} satisfies Migration;
