import type { Migration } from '../migrations';

/**
 * Crew: tareas de agentes de código, cada una en su propia VM y su propia rama.
 *
 * - crew_tasks: una tarea (repo, rama base, rama propia, prompt, agente) y su estado. Es de quien la creó
 *   (workspace_id + person_id); `shared` = 1 la muestra a su workspace (solo lectura). La VM se guarda por nombre y
 *   comando (sandbox_name, command_id) para leer su salida en vivo sin escribir en la base mientras corre.
 * - crew_task_results: lo que dejó el agente al terminar (el diff para mirar y los archivos para el pull request),
 *   aparte para que la lista no los lea. Una sola escritura por tarea.
 *
 * Diseño para la base: nada se escribe por tick. Se escribe al crear, al arrancar, al terminar y al abrir el PR.
 */
export default {
  id: '20261214_0646_crew',
  up: async (c) => {
    await c.executeMultiple(`
      CREATE TABLE IF NOT EXISTS crew_tasks (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        person_id TEXT NOT NULL,
        connection_id TEXT NOT NULL DEFAULT '',
        repo TEXT NOT NULL,
        base_branch TEXT NOT NULL DEFAULT '',
        base_sha TEXT NOT NULL DEFAULT '',
        branch TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        prompt TEXT NOT NULL DEFAULT '',
        agent TEXT NOT NULL DEFAULT 'claude-code',
        status TEXT NOT NULL DEFAULT 'queued',
        shared INTEGER NOT NULL DEFAULT 0,
        sandbox_name TEXT NOT NULL DEFAULT '',
        command_id TEXT NOT NULL DEFAULT '',
        exit_code INTEGER,
        error TEXT NOT NULL DEFAULT '',
        files_changed INTEGER NOT NULL DEFAULT 0,
        additions INTEGER NOT NULL DEFAULT 0,
        deletions INTEGER NOT NULL DEFAULT 0,
        log_tail TEXT NOT NULL DEFAULT '',
        pr_url TEXT NOT NULL DEFAULT '',
        pr_number INTEGER,
        claimed_at TEXT,
        started_at TEXT,
        finished_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_crew_tasks_owner ON crew_tasks(workspace_id, person_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_crew_tasks_shared ON crew_tasks(workspace_id, shared);
      CREATE INDEX IF NOT EXISTS idx_crew_tasks_status ON crew_tasks(status);
      CREATE TABLE IF NOT EXISTS crew_task_results (
        task_id TEXT PRIMARY KEY REFERENCES crew_tasks(id) ON DELETE CASCADE,
        workspace_id TEXT NOT NULL,
        patch TEXT NOT NULL DEFAULT '',
        patch_truncated INTEGER NOT NULL DEFAULT 0,
        files TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );
    `);
  },
} satisfies Migration;
