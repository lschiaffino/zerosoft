import type { Migration } from '../migrations';

/**
 * Apps que la plataforma abre solo a algunos workspaces (lib/workspace-apps.ts, PLATFORM_GATED_APPS). Hoy, Sign: está
 * en pausa y no se abre a workspaces nuevos salvo que el staff lo habilite.
 *
 * - `workspace_platform_apps`: una fila por workspace (owner) y app habilitada, con quién y cuándo.
 * - Los workspaces que ya usaron Sign (crearon un sobre o una plantilla) lo conservan: se les crea la fila acá.
 *
 * Idempotente y tolera correr en paralelo (IF NOT EXISTS, INSERT OR IGNORE).
 */
export default {
  id: '20261217_0426_platform_app_grants',
  up: async (c) => {
    await c.execute(
      'CREATE TABLE IF NOT EXISTS workspace_platform_apps (owner_id TEXT NOT NULL, app TEXT NOT NULL, granted_by TEXT, granted_at TEXT NOT NULL, PRIMARY KEY (owner_id, app))',
    );
    const now = new Date().toISOString();
    for (const table of ['sign_envelopes', 'sign_templates']) {
      try {
        await c.execute({
          sql: `INSERT OR IGNORE INTO workspace_platform_apps (owner_id, app, granted_by, granted_at)
                SELECT DISTINCT workspace_id, 'sign', 'migration', ? FROM ${table} WHERE workspace_id IS NOT NULL`,
          args: [now],
        });
      } catch (err) {
        // Una base sin Sign todavía: nadie lo usó.
        if (!/no such table/i.test(String(err))) throw err;
      }
    }
  },
} satisfies Migration;
