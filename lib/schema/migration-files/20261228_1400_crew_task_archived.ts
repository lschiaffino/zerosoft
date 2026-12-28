import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Crew: archivar una tarea la saca de la lista sin borrarla (vuelve con "Desarchivar" o con un seguimiento). Una
 * columna nullable, sin valor por defecto: las tareas que ya existen quedan sin archivar. Idempotente.
 */
export default {
  id: '20261228_1400_crew_task_archived',
  up: async (c: Client) => {
    try {
      await c.execute('ALTER TABLE crew_tasks ADD COLUMN archived_at TEXT');
    } catch (err) {
      if (!/duplicate column/i.test(String(err))) throw err;
    }
  },
} satisfies Migration;
