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
 * Track: automatizaciones de GitHub como Linear. `on_approved` es el status
 * cuando el PR queda listo para mergear (una review aprobada), y
 * `branch_rules` (JSON) son reglas por rama destino del PR (por ejemplo,
 * mergear a staging mueve a "En QA"), que reemplazan a las del team para los
 * PRs de esa rama. Las usa lib/track-github.ts.
 *
 * Idempotente: addColumn.
 */
export default {
  id: '20261222_0322_track_github_branch_rules',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE track_github_rules ADD COLUMN on_approved TEXT');
    await addColumn(c, "ALTER TABLE track_github_rules ADD COLUMN branch_rules TEXT NOT NULL DEFAULT '[]'");
  },
} satisfies Migration;
