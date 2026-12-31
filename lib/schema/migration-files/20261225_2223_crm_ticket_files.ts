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
 * CRM: archivos en la ficha de un ticket (lib/crm-files.ts), como los Attachments de un ticket en HubSpot. Es la
 * misma tabla de archivos de contactos, empresas y deals, con una columna más para el ticket (en cascada: la
 * papelera los guarda en el snapshot por esa FK, igual que los demás). Son los que el email del ticket adjunta.
 *
 * Aditiva e idempotente (addColumn tolera correr dos veces y en paralelo; el índice va con IF NOT EXISTS).
 */
export default {
  id: '20261225_2223_crm_ticket_files',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE crm_record_files ADD COLUMN ticket_id TEXT REFERENCES crm_tickets(id) ON DELETE CASCADE');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_record_files_ticket ON crm_record_files(ticket_id) WHERE ticket_id IS NOT NULL');
  },
} satisfies Migration;
