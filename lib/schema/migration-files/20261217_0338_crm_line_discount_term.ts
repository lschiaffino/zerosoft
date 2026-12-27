import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * CRM: descuento de monto fijo y plazo en los line items (como "Unit discount" y "Term" de HubSpot).
 *
 * - `crm_line_items.discount_amount`: descuento por unidad en la moneda del deal (0 = sin descuento fijo).
 *   Una línea usa el porcentaje o el monto fijo; el panel deja uno de los dos.
 * - `crm_line_items.term_months`: plazo en meses de una línea recurrente (NULL = un período). El total de
 *   la línea cubre todos los períodos del plazo: 12 meses de algo mensual son 12 cobros.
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
  id: '20261217_0338_crm_line_discount_term',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE crm_line_items ADD COLUMN discount_amount REAL NOT NULL DEFAULT 0');
    await addColumn(c, 'ALTER TABLE crm_line_items ADD COLUMN term_months INTEGER');
  },
} satisfies Migration;
