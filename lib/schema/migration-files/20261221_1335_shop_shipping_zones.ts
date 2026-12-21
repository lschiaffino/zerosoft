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
 * Shop: zonas dentro del país en las tarifas de envío. regions (JSON con
 * provincias o estados) y postal_codes (JSON con prefijos o rangos de código
 * postal); '[]' en los dos = todo el país, como hasta ahora
 * (shippingOptions en lib/shop-money.ts).
 *
 * Idempotente: addColumn.
 */
export default {
  id: '20261221_1335_shop_shipping_zones',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE shop_shipping_rates ADD COLUMN regions TEXT NOT NULL DEFAULT '[]'");
    await addColumn(c, "ALTER TABLE shop_shipping_rates ADD COLUMN postal_codes TEXT NOT NULL DEFAULT '[]'");
  },
} satisfies Migration;
