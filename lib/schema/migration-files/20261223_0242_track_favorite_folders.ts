import type { Migration } from '../migrations';

/**
 * Track: carpetas de Favoritos en el sidebar, como en Linear. Una fila por
 * persona con sus carpetas en JSON (`[{ id, name, keys }]`,
 * lib/track-favorite-folders.ts); el lugar de cada carpeta en el primer nivel
 * va en track_favorite_order como `folder:<id>`.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261223_0242_track_favorite_folders',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS track_favorite_folders (
        user_id TEXT PRIMARY KEY,
        folders TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
  },
} satisfies Migration;
