import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * People: cada persona decide si comparte su cumpleaños con el equipo (como el
 * "Share my birthday" de las Account Settings de BambooHR).
 * `people_employees.birthday_hidden` = 1: el cumpleaños no sale en el panel Lo que viene
 * ni en la ficha para el resto; HR y la propia persona lo siguen viendo
 * (lib/people-access.ts, canSeeBirthday). Lo cambia solo la persona.
 *
 * Idempotente y tolera correr en paralelo: addColumn.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261225_1333_people_birthday_hidden',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE people_employees ADD COLUMN birthday_hidden INTEGER NOT NULL DEFAULT 0');
  },
} satisfies Migration;
