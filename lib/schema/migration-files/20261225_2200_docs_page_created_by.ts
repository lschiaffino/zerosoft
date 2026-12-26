import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Docs: quién creó la página (la persona, no el workspace). Sirve para buscar páginas por persona.
 * Las páginas de antes quedan en NULL: para esas la búsqueda usa a quien editó el texto por última vez
 * (`content_by`). No se completa nada hacia atrás.
 *
 * Idempotente y tolera correr en paralelo: la columna va con addColumn.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261225_2200_docs_page_created_by',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE docs_pages ADD COLUMN created_by TEXT');
  },
} satisfies Migration;
