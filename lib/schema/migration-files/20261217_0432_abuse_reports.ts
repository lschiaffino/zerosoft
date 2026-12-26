import type { Migration } from '../migrations';

/**
 * Reportes de abuso de quien recibe un email de Sign o de Send (lib/abuse-reports.ts, página /report-abuse).
 *
 * - `abuse_reports`: uno por persona que reporta (hash de su IP) y workspace; el link firmado dice de qué workspace,
 *   app y pieza es. Varios reportes distintos pausan el correo de salida del workspace (lib/outbound-guard.ts).
 *
 * Idempotente y tolera correr en paralelo (IF NOT EXISTS).
 */
export default {
  id: '20261217_0432_abuse_reports',
  up: async (c) => {
    await c.execute(
      `CREATE TABLE IF NOT EXISTS abuse_reports (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        source TEXT NOT NULL,
        ref TEXT,
        reporter_hash TEXT NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      )`,
    );
    await c.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_abuse_reports_reporter ON abuse_reports (owner_id, reporter_hash)');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_abuse_reports_owner ON abuse_reports (owner_id, created_at)');
  },
} satisfies Migration;
