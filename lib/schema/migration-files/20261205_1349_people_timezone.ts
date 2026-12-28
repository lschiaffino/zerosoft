import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * People: zona horaria de cada ficha (`people_employees.timezone`, IANA, '' =
 * sin cargar). El directorio y la ficha muestran la hora local de la persona.
 * La carga ella misma o HR. Idempotente: columna con addColumn.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261205_1349_people_timezone',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE people_employees ADD COLUMN timezone TEXT NOT NULL DEFAULT ''");
  },
} satisfies Migration;
