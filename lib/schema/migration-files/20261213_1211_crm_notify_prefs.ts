import type { Migration } from '../migrations';

/**
 * CRM: avisos por persona (lib/crm-notify-prefs.ts). Una fila por persona con
 * lo que cambió respecto de los valores por defecto, en JSON
 * ({ "<evento>": { "inbox": bool, "email": bool } }). Sin fila, todo por
 * defecto. Idempotente (IF NOT EXISTS).
 */
export default {
  id: '20261213_1211_crm_notify_prefs',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_notify_prefs (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      prefs TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
  },
} satisfies Migration;
