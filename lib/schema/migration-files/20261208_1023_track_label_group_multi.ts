import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Track: grupos de labels de una o varias opciones, como en Linear. En un grupo
 * (un label con hijos) multi_select = 0 deja un solo label del grupo por issue
 * (lib/track-label-groups.ts); 1 admite varios. Los grupos que ya existían
 * quedan de una opción, como el valor por defecto de Linear: los issues que ya
 * tienen dos labels de un grupo los conservan hasta que se les suma otro.
 *
 * Idempotente y tolera correr en paralelo: columna con addColumn.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261208_1023_track_label_group_multi',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE track_labels ADD COLUMN multi_select INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
