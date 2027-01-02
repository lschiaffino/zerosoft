import type { Migration } from '../migrations';

/**
 * CRM › Calidad de datos: la última cuenta de problemas por tipo de cada workspace, para avisar a los admins
 * suscritos cuando un tipo crece (lib/crm-data-quality-alerts.ts). checked_at reclama la corrida del cron.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20270102_0319_crm_dq_snapshots',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_dq_snapshots (
      workspace_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      counts TEXT NOT NULL DEFAULT '{}',
      checked_at TEXT NOT NULL
    )`);
  },
} satisfies Migration;
