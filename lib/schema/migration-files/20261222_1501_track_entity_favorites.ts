import type { Migration } from '../migrations';

/**
 * Track: projects e initiatives favoritos, como la estrella de Linear. Por
 * persona; se ven en el sidebar junto a los issues y vistas favoritos
 * (lib/track-entity-favorites.ts). `kind` es 'plan' (project) o 'initiative'.
 * Al listar solo salen los que la persona todavía ve, así que un project
 * borrado deja una fila huérfana que no molesta.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261222_1501_track_entity_favorites',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS track_entity_favorites (
        user_id TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('plan', 'initiative')),
        entity_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (user_id, kind, entity_id)
      )
    `);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_track_entity_favorites_user ON track_entity_favorites(user_id, created_at)');
  },
} satisfies Migration;
