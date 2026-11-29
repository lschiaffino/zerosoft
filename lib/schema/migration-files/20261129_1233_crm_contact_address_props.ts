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
 * CRM: propiedades de fábrica de contacto que HubSpot trae y acá iban como
 * propias: celular, dirección, estado o región, código postal, zona horaria
 * (IANA, '' = sin elegir) y LinkedIn. Texto, '' = sin valor. Aditiva e
 * idempotente (addColumn tolera correr dos veces y en paralelo).
 */
export default {
  id: '20261129_1233_crm_contact_address_props',
  up: async (c) => {
    for (const col of ['mobile_phone', 'street_address', 'state', 'postal_code', 'time_zone', 'linkedin_url']) {
      await addColumn(c, `ALTER TABLE crm_contacts ADD COLUMN ${col} TEXT NOT NULL DEFAULT ''`);
    }
  },
} satisfies Migration;
