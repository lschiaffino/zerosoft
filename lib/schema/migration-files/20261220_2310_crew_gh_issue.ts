import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

/**
 * Crew desde un issue de GitHub: la tarea recuerda el número del issue del repo del que salió (NULL si no salió de
 * uno). La página de la tarea lo enlaza y el PR lleva "Fixes #<n>" para que GitHub lo cierre al mergear. Se escribe
 * una sola vez, al crear la tarea.
 */
export default {
  id: '20261220_2310_crew_gh_issue',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE crew_tasks ADD COLUMN gh_issue INTEGER');
  },
} satisfies Migration;
