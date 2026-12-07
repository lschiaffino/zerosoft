import type { Migration } from '../migrations';

/**
 * CRM: reglas de etapas para el pipeline de leads y el lifecycle
 * (lib/crm-object-rules.ts), con el mismo formato que las de los pipelines de
 * deals (crm_pipelines.skip_rule, back_rule, create_rule, edit_rule). Una
 * fila por workspace y objeto ('lead' o 'lifecycle'); sin fila = sin reglas.
 * Idempotente (IF NOT EXISTS).
 */
export default {
  id: '20261207_1720_crm_object_stage_rules',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS crm_object_stage_rules (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        object TEXT NOT NULL CHECK (object IN ('lead', 'lifecycle')),
        skip_rule TEXT NOT NULL DEFAULT '',
        back_rule TEXT NOT NULL DEFAULT '',
        create_rule TEXT NOT NULL DEFAULT '',
        edit_rule TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (user_id, object)
      )
    `);
  },
} satisfies Migration;
