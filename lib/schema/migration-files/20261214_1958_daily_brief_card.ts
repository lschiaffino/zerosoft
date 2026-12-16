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
 * La tarjeta "Hoy" arriba de Lines e Inbox (lib/daily-brief.ts) pasa a ser opcional y arranca apagada para todos:
 * daily_brief_prefs.card = 1 solo si la persona la prendió en Ajustes › Avisos › Resumen del día › Avanzado. Las
 * filas que ya existen (las de quien pidió el email) quedan en 0. Idempotente.
 */
export default {
  id: '20261214_1958_daily_brief_card',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE daily_brief_prefs ADD COLUMN card INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
