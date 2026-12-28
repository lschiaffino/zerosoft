import type { Migration } from '../migrations';

/**
 * Historial de las alertas de Pulse: una fila por cada vez que el cron mira
 * una alerta, con el resultado (ok, disparada, sigue disparada, sin datos o
 * error), el valor, el anterior y a quién se avisó (en la app, por email y al
 * webhook). Se guardan las últimas 50 por alerta y se borran con ella.
 * Idempotente.
 */
export default {
  id: '20261213_1334_pulse_alert_checks',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS analytics_alert_checks (
      id TEXT PRIMARY KEY,
      alert_id TEXT NOT NULL REFERENCES analytics_alerts(id) ON DELETE CASCADE,
      checked_at INTEGER NOT NULL,
      outcome TEXT NOT NULL,
      value REAL,
      previous REAL,
      notified INTEGER NOT NULL DEFAULT 0,
      emailed INTEGER NOT NULL DEFAULT 0,
      webhook TEXT
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_analytics_alert_checks_alert ON analytics_alert_checks(alert_id, checked_at)');
  },
} satisfies Migration;
