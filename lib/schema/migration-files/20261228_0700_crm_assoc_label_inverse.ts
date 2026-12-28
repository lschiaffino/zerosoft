import type { Migration } from '../migrations';

/**
 * CRM: etiquetas de asociación pareadas, como las de HubSpot ("Jefe de" de un
 * lado, "Reporta a" del otro).
 *
 * - `inverse_name`: el nombre que se ve desde la otra punta del vínculo
 *   ('' = el mismo nombre de los dos lados). Qué punta ve cada nombre está en
 *   lib/crm-assoc-labels.ts (assocLabelSide).
 *
 * Solo agrega una columna. Idempotente y segura en paralelo.
 */
export default {
  id: '20261228_0700_crm_assoc_label_inverse',
  up: async (c) => {
    try {
      await c.execute("ALTER TABLE crm_association_labels ADD COLUMN inverse_name TEXT NOT NULL DEFAULT ''");
    } catch (err) {
      if (!/duplicate column/i.test(String(err))) throw err;
    }
  },
} satisfies Migration;
