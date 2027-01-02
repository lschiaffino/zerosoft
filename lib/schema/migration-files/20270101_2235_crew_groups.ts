import type { Migration } from '../migrations';

/**
 * Crew: el pull request que junta las partes de un pedido repartido por el coordinador (lib/crew/core.ts
 * openGroupPr). Una fila por grupo, escrita solo al abrir el PR y al subirle cambios nuevos: nada por tick.
 * `merged_key` es la huella de los archivos subidos la última vez, para no subir un commit vacío.
 *
 * Idempotente (IF NOT EXISTS tolera correr dos veces y en paralelo).
 */
export default {
  id: '20270101_2235_crew_groups',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS crew_groups (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        person_id TEXT NOT NULL,
        branch TEXT NOT NULL,
        pr_url TEXT NOT NULL,
        pr_number INTEGER NOT NULL,
        pr_sha TEXT NOT NULL,
        merged_key TEXT NOT NULL DEFAULT '',
        parts TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crew_groups_person ON crew_groups(workspace_id, person_id)');
  },
} satisfies Migration;
