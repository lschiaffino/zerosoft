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
 * CRM: varias etiquetas por asociación (como los labels de HubSpot, donde un
 * contacto puede ser "Decisor" y "Contacto de facturación" de la misma empresa).
 *
 * - `labels`: lista JSON con todas las etiquetas de la asociación, en las tres
 *   tablas con etiqueta (contacto ↔ empresa, deal ↔ empresa, deal ↔ contacto).
 *   `label` sigue siendo la primera, así lo que solo lee o escribe una
 *   (filtros, export, sync con HubSpot, importación) sigue andando; si alguien
 *   cambia solo `label`, la lista deja de valer y cuenta ese único label
 *   (lib/crm-assoc-labels.ts assocLabelsOf).
 * - '' = sin lista guardada (las filas de antes): cuenta `label`.
 *
 * Solo agrega columnas. Idempotente y segura en paralelo (addColumn).
 */
export default {
  id: '20261223_1442_crm_assoc_multi_labels',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_contact_companies ADD COLUMN labels TEXT NOT NULL DEFAULT ''");
    await addColumn(c, "ALTER TABLE crm_deal_companies ADD COLUMN labels TEXT NOT NULL DEFAULT ''");
    await addColumn(c, "ALTER TABLE crm_deal_contacts ADD COLUMN labels TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
