import type { Migration } from '../migrations';

/**
 * Track: versiones anteriores de la descripción de un issue (lib/track-description-history.ts). Cada fila es el
 * texto que había antes de un cambio, con quién lo cambió y cuándo; se borran con el issue. No toca filas
 * existentes: la historia empieza con el próximo cambio de cada descripción.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261225_0900_track_description_versions',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS track_issue_description_versions (
      id TEXT PRIMARY KEY,
      issue_id TEXT NOT NULL REFERENCES track_issues(id) ON DELETE CASCADE,
      description TEXT NOT NULL,
      replaced_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await c.execute(
      'CREATE INDEX IF NOT EXISTS idx_track_issue_description_versions_issue ON track_issue_description_versions(issue_id, created_at)',
    );
  },
} satisfies Migration;
