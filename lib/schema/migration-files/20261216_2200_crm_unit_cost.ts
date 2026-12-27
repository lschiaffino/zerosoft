import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * CRM: costo unitario de productos y line items (como el "Unit cost" de HubSpot), para ver el margen del deal.
 *
 * - `crm_products.unit_cost`: lo que le cuesta al equipo una unidad, en la moneda del producto (NULL = sin cargar).
 * - `crm_line_items.unit_cost`: copia del producto al agregarlo (convertida a la moneda del deal) o cargada a mano.
 *   Es interno: no va al snapshot del quote ni a la página pública.
 *
 * Idempotente y tolera correr en paralelo: columnas con addColumn.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261216_2200_crm_unit_cost',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE crm_products ADD COLUMN unit_cost REAL');
    await addColumn(c, 'ALTER TABLE crm_line_items ADD COLUMN unit_cost REAL');
  },
} satisfies Migration;
