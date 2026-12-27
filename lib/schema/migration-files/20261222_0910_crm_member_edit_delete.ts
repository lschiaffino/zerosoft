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
 * CRM: qué registros editan y cuáles borran los members, aparte de cuáles ven (como View, Edit y
 * Delete de HubSpot). crm_settings.member_edit y member_delete: 'all' | 'team' | 'mine' | 'none';
 * nunca valen más que member_visibility (lib/crm-record-access.ts). Por defecto 'all': quien ve un
 * registro lo edita y lo borra, como hasta ahora.
 *
 * Aditiva e idempotente (addColumn tolera correr dos veces y en paralelo).
 */
export default {
  id: '20261222_0910_crm_member_edit_delete',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE crm_settings ADD COLUMN member_edit TEXT NOT NULL DEFAULT 'all'");
    await addColumn(c, "ALTER TABLE crm_settings ADD COLUMN member_delete TEXT NOT NULL DEFAULT 'all'");
  },
} satisfies Migration;
