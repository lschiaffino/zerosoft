import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Inbox: etiquetas por IA y archivado automático (lib/inbox/ai-labels.ts).
 *
 * - `inbox_folders.ai`: JSON de la etiqueta por IA de la carpeta
 *   (`{ prompt, skipInbox, markRead }`); '' = carpeta común.
 * - inbox_ai_label_queue: correos por clasificar, uno por hilo (clave primaria
 *   thread_id: un hilo con dos correos nuevos se clasifica una vez, con el
 *   último). `due_at` es el último correo entrante que lo puso en la cola;
 *   `claimed_until` lo reclama una corrida del cron (compare-and-set) y
 *   `attempts` corta los reintentos: si la IA no responde, el hilo queda en la
 *   bandeja como estaba.
 * - inbox_ai_label_blocks: correcciones a mano. Quien saca un hilo de una
 *   carpeta deja la marca y la IA no lo vuelve a poner ahí; ponerlo a mano la
 *   borra.
 *
 * Idempotente y tolera correr en paralelo: columna con addColumn, tablas e
 * índices IF NOT EXISTS.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261205_0105_inbox_ai_labels',
  up: async (c) => {
    await addColumn(c, "ALTER TABLE inbox_folders ADD COLUMN ai TEXT NOT NULL DEFAULT ''");
    await c.execute(`
      CREATE TABLE IF NOT EXISTS inbox_ai_label_queue (
        thread_id TEXT PRIMARY KEY REFERENCES inbox_threads(id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        due_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        claimed_until TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_inbox_ai_label_queue_due ON inbox_ai_label_queue(due_at)');
    await c.execute(`
      CREATE TABLE IF NOT EXISTS inbox_ai_label_blocks (
        thread_id TEXT NOT NULL REFERENCES inbox_threads(id) ON DELETE CASCADE,
        folder_id TEXT NOT NULL REFERENCES inbox_folders(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (thread_id, folder_id)
      )
    `);
  },
} satisfies Migration;
