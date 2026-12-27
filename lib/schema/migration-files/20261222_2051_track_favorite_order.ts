import type { Migration } from '../migrations';

/**
 * Track: el orden de Favoritos en el sidebar, como en Linear (se reordenan
 * arrastrando). Una fila por persona con la lista de claves (`issue:<id>`,
 * `plan:<id>`, `view:<id>`...) en JSON (lib/track-favorite-order.ts). Una clave
 * de algo que ya no es favorito no molesta: el sidebar solo ordena lo que ve.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261222_2051_track_favorite_order',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS track_favorite_order (
        user_id TEXT PRIMARY KEY,
        keys TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
  },
} satisfies Migration;
