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
 * CRM: la fecha de cierre de un deal pasa a hoy cuando se gana o se pierde, como en HubSpot
 * (lib/crm-deal-close.ts). crm_pipelines.close_date_auto: 1 (por defecto) la pone sola; 0 la deja como
 * estaba. Se cambia en Ajustes › Ventas › Reglas de pipeline.
 *
 * Aditiva e idempotente (addColumn tolera correr dos veces y en paralelo). No toca los deals que ya existen.
 */
export default {
  id: '20261220_0350_crm_pipeline_close_date_auto',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE crm_pipelines ADD COLUMN close_date_auto INTEGER NOT NULL DEFAULT 1');
  },
} satisfies Migration;
