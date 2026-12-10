import type { Migration } from '../migrations';

/**
 * Track: documentos de projects e iniciativas, como en Linear. Cada documento
 * es una página de Docs (docs_pages) enlazada a un project o a una iniciativa
 * (lib/track-documents.ts).
 *
 * - entity_type / entity_id: 'plan' (track_plans) o 'initiative' (track_initiatives).
 * - page_id: la página de Docs.
 * - workspace_id: el workspace de Docs de la página (docs_pages.user_id).
 * - created_by: quien la sumó (persona real).
 *
 * Además pasa a la lista los documentos que el importador de Linear dejó como
 * links de los resources del project (`/app/docs/<id>`); los links quedan.
 *
 * Idempotente: CREATE ... IF NOT EXISTS e INSERT OR IGNORE.
 */
export default {
  id: '20261210_0930_track_documents',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS track_documents (
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      page_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      created_by TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (entity_type, entity_id, page_id)
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_documents_page ON track_documents(page_id)');
    await c.execute(`INSERT OR IGNORE INTO track_documents (entity_type, entity_id, page_id, workspace_id, created_by, created_at)
      SELECT 'plan', p.id, d.id, d.user_id, NULL, COALESCE(p.updated_at, p.created_at)
      FROM track_plans p, json_each(CASE WHEN json_valid(p.links) THEN p.links ELSE '[]' END) j
      JOIN docs_pages d ON json_extract(CASE WHEN j.type = 'object' THEN j.value ELSE '{}' END, '$.url') = '/app/docs/' || d.id
      WHERE p.links LIKE '%/app/docs/%'`);
  },
} satisfies Migration;
