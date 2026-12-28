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
 * Track: el aviso de una vista suscripta también por DM de Slack, vista por
 * vista ("También en Slack" en el menú de vistas). slack = 1: cuando un issue
 * entra a la vista, el aviso de la bandeja sale además por el DM personal de
 * Slack (lib/track-slack-dm.ts), si la persona tiene los DMs prendidos y su
 * cuenta confirmada en ese workspace. 0 (lo de antes): solo la bandeja.
 * Aditiva e idempotente (addColumn tolera correr dos veces y en paralelo).
 */
export default {
  id: '20261209_0236_track_view_subscriptions_slack',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE track_view_subscriptions ADD COLUMN slack INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
