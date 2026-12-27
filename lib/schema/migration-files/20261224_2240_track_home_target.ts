import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

async function addColumn(client: Client, sql: string): Promise<void> {
  try {
    await client.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

/**
 * Track: el destino de la vista de inicio cuando es el cycle en curso de un team o una vista favorita
 * (lib/track-home.ts). `track_user_prefs.home_target`: el id del team o la clave del favorito (`view:<id>`,
 * `pview:<id>`); NULL en las demás. Idempotente con addColumn.
 */
export default {
  id: '20261224_2240_track_home_target',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE track_user_prefs ADD COLUMN home_target TEXT');
  },
} satisfies Migration;
