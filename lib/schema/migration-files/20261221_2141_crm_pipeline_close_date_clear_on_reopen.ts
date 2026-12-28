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
 * CRM: borrar la fecha de cierre de un deal cuando se reabre (pasa de ganado o perdido a una etapa
 * abierta), como la opción de HubSpot (lib/crm-deal-close.ts). crm_pipelines.close_date_clear_on_reopen:
 * 0 (por defecto) la conserva; 1 la borra. Se cambia en Ajustes › Ventas › Reglas de pipeline.
 *
 * Aditiva e idempotente (addColumn tolera correr dos veces y en paralelo). No toca los deals que ya existen.
 */
export default {
  id: '20261221_2141_crm_pipeline_close_date_clear_on_reopen',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE crm_pipelines ADD COLUMN close_date_clear_on_reopen INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
