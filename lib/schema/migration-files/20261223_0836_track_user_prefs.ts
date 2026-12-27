import type { Migration } from '../migrations';

/**
 * Track: preferencias de cada persona, como Preferences › Automations and
 * workflows de Linear (lib/track-user-prefs.ts):
 * - assign_new_to_me: el composer arranca con la persona como asignada;
 * - branch_copy_start / branch_copy_assign: copiar el nombre de la rama de git
 *   pasa el issue a empezado y se lo asigna si no tenía a nadie;
 * - start_assigns_me: pasar a empezado un issue sin asignar se lo asigna.
 * Todas apagadas por defecto: nada cambia para quien no las prende.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261223_0836_track_user_prefs',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS track_user_prefs (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        assign_new_to_me INTEGER NOT NULL DEFAULT 0,
        branch_copy_start INTEGER NOT NULL DEFAULT 0,
        branch_copy_assign INTEGER NOT NULL DEFAULT 0,
        start_assigns_me INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      )
    `);
  },
} satisfies Migration;
