import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/** Texto con algún acento suelto (U+0300 a U+036F): el único que puede cambiar al componerlo. */
const HAS_MARK = "GLOB '*[' || char(768) || '-' || char(879) || ']*'";
const BATCH = 500;

/**
 * Recorre la tabla por id y deja en forma compuesta (NFC) las columnas de las filas que tienen acentos sueltos.
 * Solo escribe las filas que cambian; no toca updated_at (el texto es el mismo, escrito de la otra manera).
 */
async function normalize(c: Client, table: string, columns: string[]): Promise<void> {
  const where = columns.map((col) => `${col} ${HAS_MARK}`).join(' OR ');
  let after = '';
  for (;;) {
    const res = await c.execute({ sql: `SELECT id, ${columns.join(', ')} FROM ${table} WHERE id > ? AND (${where}) ORDER BY id LIMIT ${BATCH}`, args: [after] });
    const rows = res.rows as unknown as Array<Record<string, string | null>>;
    if (!rows.length) return;
    for (const row of rows) {
      const next = columns.map((col) => (typeof row[col] === 'string' ? (row[col] as string).normalize('NFC') : row[col]));
      if (columns.every((col, i) => next[i] === row[col])) continue;
      await c.execute({ sql: `UPDATE ${table} SET ${columns.map((col) => `${col} = ?`).join(', ')} WHERE id = ?`, args: [...next, row.id as string] });
    }
    after = rows[rows.length - 1].id as string;
    if (rows.length < BATCH) return;
  }
}

/**
 * Track: títulos, descripciones y comentarios en forma compuesta (NFC). Un texto pegado desde macOS puede traer
 * "ó" como "o" + acento suelto (NFD): se ve igual, pero la búsqueda sin acentos no lo encontraba
 * (lib/track-search-text.ts). Desde ahora se guarda compuesto; esta migración arregla lo que ya estaba. Solo
 * lee las filas con acentos sueltos y solo escribe las que cambian. Se puede correr más de una vez.
 */
export default {
  id: '20261224_2330_track_text_nfc',
  up: async (c) => {
    await normalize(c, 'track_issues', ['title', 'description']);
    await normalize(c, 'track_issue_comments', ['body']);
  },
} satisfies Migration;
