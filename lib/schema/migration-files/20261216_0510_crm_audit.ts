import type { Migration } from '../migrations';

/**
 * CRM: registro de auditoría del workspace (lib/crm-audit.ts). Una fila por
 * export, import, borrado masivo o cambio de ajustes: quién (actor_id y su
 * nombre a ese momento), en qué workspace (workspace_id = id del owner), qué
 * acción, sobre qué objeto, cuántos registros, el nombre de lo que cambió y
 * datos chicos en JSON. Se poda al año (cron tick).
 *
 * Idempotente y tolera correr en paralelo: IF NOT EXISTS.
 */
export default {
  id: '20261216_0510_crm_audit',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_audit (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      actor_id TEXT,
      actor_label TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      entity TEXT,
      count INTEGER,
      target TEXT NOT NULL DEFAULT '',
      meta TEXT NOT NULL DEFAULT '{}',
      ip TEXT,
      created_at TEXT NOT NULL
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_audit_ws ON crm_audit(workspace_id, created_at)');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_audit_actor ON crm_audit(workspace_id, actor_id, created_at)');
  },
} satisfies Migration;
