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
 * Labels de asociación deal ↔ empresa (como HubSpot: "Revendedor", "Cliente
 * final"): crm_deal_companies.label guarda `custom:<id>` de un label propio
 * del par 'deal_company' ('' = sin label). Idempotente.
 */
export default {
  id: '20261213_0147_crm_deal_company_label',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_deal_companies ADD COLUMN label TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
