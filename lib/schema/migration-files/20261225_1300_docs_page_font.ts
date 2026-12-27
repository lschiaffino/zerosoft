import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Docs: tipografía de la página (como "Default / Serif / Mono" de Notion). NULL = la de siempre;
 * 'serif' o 'mono' cambian la letra del título y del texto de esa página.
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
  id: '20261225_1300_docs_page_font',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE docs_pages ADD COLUMN font TEXT');
  },
} satisfies Migration;
