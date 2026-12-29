import type { Migration } from '../migrations';

/**
 * People: capacitaciones (lib/people-training.ts). `people_training_types`
 * son los cursos que define HR; `people_training_records`, cada vez que una
 * persona completó uno. Borrar la ficha o el curso borra sus registros.
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261229_1335_people_training',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS people_training_types (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT '',
        required INTEGER NOT NULL DEFAULT 0,
        renew_months INTEGER,
        due_days INTEGER,
        url TEXT NOT NULL DEFAULT '',
        self_complete INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    await c.execute('CREATE INDEX IF NOT EXISTS people_training_types_ws ON people_training_types (workspace_id)');
    await c.execute(`
      CREATE TABLE IF NOT EXISTS people_training_records (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        employee_id TEXT NOT NULL REFERENCES people_employees(id) ON DELETE CASCADE,
        type_id TEXT NOT NULL REFERENCES people_training_types(id) ON DELETE CASCADE,
        completed_on TEXT NOT NULL,
        hours REAL,
        instructor TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);
    await c.execute('CREATE INDEX IF NOT EXISTS people_training_records_employee ON people_training_records (workspace_id, employee_id, completed_on)');
    await c.execute('CREATE INDEX IF NOT EXISTS people_training_records_type ON people_training_records (workspace_id, type_id)');
  },
} satisfies Migration;
