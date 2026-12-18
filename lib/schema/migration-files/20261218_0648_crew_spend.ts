import type { Migration } from '../migrations';

/**
 * Crew: lo que gastan los agentes y el tope mensual del workspace.
 *
 * - crew_usage: una fila por ronda de una tarea (pedido original o seguimiento) que llegó a correr el agente, con el
 *   costo en micro-dólares (Claude Code lo informa; Codex solo informa tokens y el costo es una estimación, con
 *   estimated = 1). No se borra con la tarea: el gasto del mes sigue contando.
 * - crew_spend_limits: el tope del mes por workspace, en centavos, lo ponen dueñas y admins. Sin fila, sin tope.
 */
export default {
  id: '20261218_0648_crew_spend',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS crew_usage (
        task_id TEXT NOT NULL,
        round INTEGER NOT NULL DEFAULT 0,
        workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        person_id TEXT NOT NULL DEFAULT '',
        agent TEXT NOT NULL DEFAULT '',
        cost_micros INTEGER NOT NULL DEFAULT 0,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        estimated INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        PRIMARY KEY (task_id, round)
      )
    `);
    await c.execute('CREATE INDEX IF NOT EXISTS crew_usage_ws_created ON crew_usage (workspace_id, created_at)');
    await c.execute(`
      CREATE TABLE IF NOT EXISTS crew_spend_limits (
        workspace_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        monthly_cents INTEGER NOT NULL,
        updated_by TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      )
    `);
  },
} satisfies Migration;
