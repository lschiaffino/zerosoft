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
 * CRM: crm_settings.auto_create_company. 1 = un contacto nuevo (o uno al que
 * le cambia el email) cuyo dominio de empresa no tiene empresa en el
 * workspace crea una con ese dominio y queda asociado (lib/crm.ts,
 * companyForContactEmail), como "Create and associate companies with
 * contacts" de HubSpot. 0 por defecto: un workspace que ya existe no empieza
 * a crear empresas sin que un admin lo prenda. Idempotente (addColumn).
 */
export default {
  id: '20261206_2322_crm_auto_create_company',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE crm_settings ADD COLUMN auto_create_company INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
