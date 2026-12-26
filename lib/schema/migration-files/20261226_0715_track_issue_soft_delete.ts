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
 * Track: un issue borrado queda 30 días en "Borrados hace poco" de su team (lib/track-trash.ts), como Linear.
 *
 * - deleted_at: cuándo se borró (NULL = vivo). deleted_by: quién. deleted_root_id: el issue que se borró a mano;
 *   sus sub-issues se van con él y llevan su id, así se restauran o se borran del todo juntos.
 * - track_issues_live: la vista que leen todas las consultas (los vivos). La tabla solo la leen la papelera, la
 *   purga y lo que tiene que contar también los borrados (identificadores en uso), ver tests/unit/track-trash-reads.
 * - El índice es parcial: solo entran los borrados, así que crearlo no escribe nada sobre los issues de hoy.
 *
 * No toca filas existentes: lo que ya se borró antes de esta migración no vuelve.
 * Idempotente: addColumn tolera la columna repetida; IF NOT EXISTS en la vista y el índice.
 */
export default {
  id: '20261226_0715_track_issue_soft_delete',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE track_issues ADD COLUMN deleted_at TEXT');
    await addColumn(c, 'ALTER TABLE track_issues ADD COLUMN deleted_by TEXT');
    await addColumn(c, 'ALTER TABLE track_issues ADD COLUMN deleted_root_id TEXT');
    await c.execute('CREATE VIEW IF NOT EXISTS track_issues_live AS SELECT * FROM track_issues WHERE deleted_at IS NULL');
    await c.execute(
      'CREATE INDEX IF NOT EXISTS idx_track_issues_deleted ON track_issues(project_id, deleted_at) WHERE deleted_at IS NOT NULL',
    );
  },
} satisfies Migration;
