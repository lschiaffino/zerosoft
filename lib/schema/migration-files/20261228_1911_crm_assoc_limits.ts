import type { Migration } from '../migrations';

/**
 * CRM: límites de asociaciones por par de objetos (lib/crm-assoc-limits.ts), como en HubSpot: "cada deal con hasta
 * 1 empresa". Una fila por dirección con límite (sin fila = sin límite).
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261228_1911_crm_assoc_limits',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_assoc_limits (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      from_object TEXT NOT NULL,
      to_object TEXT NOT NULL,
      max_count INTEGER NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, from_object, to_object)
    )`);
  },
} satisfies Migration;
