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
 * CRM: precio de un producto en otras monedas (lib/crm-products.ts), como los
 * precios por moneda de HubSpot. JSON { "EUR": 90, "BRL": 500 } sin la moneda
 * principal del producto; '{}' = solo el precio principal. Idempotente.
 */
export default {
  id: '20261218_1915_crm_product_prices',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_products ADD COLUMN prices TEXT NOT NULL DEFAULT '{}'");
  },
} satisfies Migration;
