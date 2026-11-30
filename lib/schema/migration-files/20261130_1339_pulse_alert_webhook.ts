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
 * Pulse: las alertas sobre insights también avisan a un webhook (Slack,
 * Discord o cualquier URL que reciba JSON).
 *
 * - analytics_alerts.webhook_url: la URL cifrada con lib/secret-box, o NULL.
 * - analytics_alerts.webhook_error: el último error de entrega ('' si salió bien).
 * - analytics_alerts.webhook_sent_at: ms de la última entrega que salió bien.
 *
 * Idempotente: columnas con addColumn.
 */
export default {
  id: '20261130_1339_pulse_alert_webhook',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE analytics_alerts ADD COLUMN webhook_url TEXT');
    await addColumn(c, 'ALTER TABLE analytics_alerts ADD COLUMN webhook_error TEXT');
    await addColumn(c, 'ALTER TABLE analytics_alerts ADD COLUMN webhook_sent_at INTEGER');
  },
} satisfies Migration;
