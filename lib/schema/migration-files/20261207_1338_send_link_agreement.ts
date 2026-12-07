import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Send: acuerdo de un clic antes de ver un link. El texto va en el link
 * (send_links.agreement_text, vacío = sin acuerdo). Cuándo aceptó cada persona
 * queda en su sesión (send_sessions.agreed_at, se borra con el email o al
 * cambiar las reglas) y se copia a cada visita (send_visits.agreed_at), que dura
 * más que la sesión y es lo que muestran los números.
 *
 * Idempotente y tolera correr en paralelo: columnas con addColumn.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261207_1338_send_link_agreement',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE send_links ADD COLUMN agreement_text TEXT NOT NULL DEFAULT ''");
    await addColumn(c, 'ALTER TABLE send_sessions ADD COLUMN agreed_at TEXT');
    await addColumn(c, 'ALTER TABLE send_visits ADD COLUMN agreed_at TEXT');
  },
} satisfies Migration;
