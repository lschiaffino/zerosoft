import type { Migration } from '../migrations';

/**
 * Crew: workspaces, como en Orca. Un workspace es un repo en su propia rama dentro de una VM que vive mientras se
 * usa (persistente: se detiene sola y vuelve con sus archivos), con terminales interactivas para el agente.
 *
 * Base: se escribe al crear, cuando la VM queda lista o falla, al renombrar, al abrir o actualizar el PR y al
 * archivar. Lo que pasa en las terminales (lo que se escribe, lo que imprime el agente, si trabaja o espera) no pasa
 * por la base; el árbol de paneles se guarda en el navegador.
 */
export default {
  id: '20261219_2314_crew_workspaces',
  up: async (c) => {
    await c.executeMultiple(`
      CREATE TABLE IF NOT EXISTS crew_workspaces (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        person_id TEXT NOT NULL,
        connection_id TEXT NOT NULL DEFAULT '',
        repo TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        base_branch TEXT NOT NULL DEFAULT '',
        base_sha TEXT NOT NULL DEFAULT '',
        branch TEXT NOT NULL,
        agent TEXT NOT NULL DEFAULT 'claude-code',
        status TEXT NOT NULL DEFAULT 'creating',
        error TEXT NOT NULL DEFAULT '',
        sandbox_name TEXT NOT NULL DEFAULT '',
        track_issue_id TEXT NOT NULL DEFAULT '',
        pr_url TEXT NOT NULL DEFAULT '',
        pr_number INTEGER,
        pr_sha TEXT NOT NULL DEFAULT '',
        claimed_at TEXT,
        ready_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_crew_workspaces_owner ON crew_workspaces(workspace_id, person_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_crew_workspaces_status ON crew_workspaces(status);
    `);
  },
} satisfies Migration;
