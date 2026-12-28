/**
 * "Convertir en base de datos" desde una tabla simple (como Notion). Puro: lo usan el editor y los tests.
 *   - La primera columna es el título; con fila de encabezado, sus celdas son los nombres de las propiedades.
 *   - Las demás columnas son texto, salvo que todos sus valores sean números, fechas ISO, links o emails.
 *   - Las celdas pasan a texto plano (la base no guarda negrita ni colores); una columna de links guarda la URL.
 *   - Las filas vacías no pasan (serían filas "Sin título").
 */
import type { DbProperty, DbPropertyType, DbRow, DbValue, DbViewConfig, DocsBlock, DocsBlockType, DocsDatabase } from './docs-types';
import { DB_MAX_PROPERTIES, DB_MAX_ROWS, newDbId } from './docs-database';
import { htmlCellToText, htmlRows } from './docs-table-cells';
import { spanGrid, normalizeMerges } from './docs-table-merge';

export interface TableToDatabaseLabels {
  /** Nombre del título cuando no hay fila de encabezado ("Name"). */
  name: string;
  /** Nombre de las demás columnas sin encabezado: recibe el número de columna (1-based). */
  column: (n: number) => string;
}

const NUMBER_RE = /^-?\d+(\.\d+)?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const URL_RE = /^https?:\/\/\S+$/i;
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
/** Una celda que es solo un link: `<a href="…">texto</a>`. */
const ONLY_LINK_RE = /^\s*<a\s[^>]*href="([^"]+)"[^>]*>[\s\S]*?<\/a>\s*$/i;

function decodeAttr(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** La URL de una celda que es un link (o una URL escrita), o null. */
function cellUrl(html: string, text: string): string | null {
  const m = ONLY_LINK_RE.exec(html);
  if (m) {
    const href = decodeAttr(m[1]);
    return URL_RE.test(href) ? href : null;
  }
  return URL_RE.test(text) ? text : null;
}

function columnType(cells: Array<{ html: string; text: string }>): DbPropertyType {
  const filled = cells.filter((c) => c.text !== '' || ONLY_LINK_RE.test(c.html));
  if (!filled.length) return 'text';
  if (filled.every((c) => NUMBER_RE.test(c.text))) return 'number';
  if (filled.every((c) => DATE_RE.test(c.text) && !Number.isNaN(Date.parse(c.text)))) return 'date';
  if (filled.every((c) => cellUrl(c.html, c.text) !== null)) return 'url';
  if (filled.every((c) => EMAIL_RE.test(c.text))) return 'email';
  return 'text';
}

function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const key = name.toLowerCase();
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return n === 1 ? name : `${name} ${n}`;
  });
}

/** La base que sale de un bloque `table`. */
export function tableToDatabase(
  block: DocsBlock,
  labels: TableToDatabaseLabels,
  now = new Date().toISOString(),
  newId: () => string = newDbId,
): DocsDatabase {
  const html = htmlRows(block);
  const height = html.length;
  const width = Math.min(DB_MAX_PROPERTIES, Math.max(1, ...html.map((r) => r.length)));
  // Las celdas tapadas por una combinada quedan vacías: el valor vive en la de arriba a la izquierda.
  const spans = spanGrid(normalizeMerges(block.cell_merges, height, width), height, width);
  const grid = html.map((row, r) =>
    Array.from({ length: width }, (_, c) => {
      const cell = spans[r]?.[c]?.covered ? '' : (row[c] ?? '');
      return {
        html: cell,
        text: htmlCellToText(cell).replace(/\s+/g, ' ').trim(),
      };
    }),
  );
  const header = block.header_row && grid.length ? grid[0] : null;
  const body = (header ? grid.slice(1) : grid).filter((row) => row.some((c) => c.text !== '' || ONLY_LINK_RE.test(c.html)));

  const names = uniqueNames(Array.from({ length: width }, (_, c) => header?.[c]?.text || (c === 0 ? labels.name : labels.column(c + 1))));
  const properties: DbProperty[] = names.map((name, c) => ({
    id: newId(),
    name,
    type: c === 0 ? 'title' : columnType(body.map((row) => row[c])),
  }));

  const rows: DbRow[] = body.slice(0, DB_MAX_ROWS).map((row) => {
    const values: Record<string, DbValue> = {};
    properties.forEach((prop, c) => {
      const { html: cellHtml, text } = row[c];
      if (prop.type === 'number') {
        if (text) values[prop.id] = Number(text);
      } else if (prop.type === 'url') {
        const url = cellUrl(cellHtml, text);
        if (url) values[prop.id] = url;
      } else if (text) {
        values[prop.id] = text;
      }
    });
    return { id: newId(), values, created_at: now, updated_at: now };
  });

  const view: DbViewConfig = { id: newId(), name: '', type: 'table' };
  return { properties, rows, views: [view], active_view: view.id };
}

/** Campos de la tabla que no tienen sentido en otro tipo de bloque. */
const TABLE_FIELDS = ['rows', 'cells', 'header_row', 'header_col', 'cell_bg', 'cell_merges', 'col_widths'] as const;

/** El bloque `table` convertido en `database` (mismo id, indent y color). */
export function tableBlockToDatabase(block: DocsBlock, labels: TableToDatabaseLabels, now?: string): DocsBlock {
  const next: DocsBlock = {
    ...block,
    type: 'database',
    content: '',
    db: tableToDatabase(block, labels, now),
  };
  for (const f of TABLE_FIELDS) delete (next as unknown as Record<string, unknown>)[f];
  delete next.level;
  return next;
}

/**
 * Bloques que "Convertir en" puede cambiar sin perder nada: los de texto, el divisor y la subpágina
 * (su contenido es el link a la página). Imágenes, archivos, links con vista previa, columnas,
 * bloques sincronizados y los avanzados guardan lo suyo fuera del texto: convertidos, desaparecían.
 */
const TURNABLE = new Set<DocsBlockType>([
  'paragraph',
  'heading',
  'bulleted_list_item',
  'numbered_list_item',
  'todo',
  'quote',
  'code',
  'toggle',
  'callout',
  'divider',
  'subpage',
]);

/**
 * "Convertir en" para un bloque: una tabla solo puede pasar a base de datos (cualquier otro tipo
 * perdería las celdas); una base, un archivo, un embed o un contenedor no se convierten (como en
 * Notion, que en esos bloques no ofrece "Convertir en"). Los de texto, sin cambios.
 */
export function turnIntoOptionsFor<T extends { type: DocsBlockType; linked?: boolean }>(blockType: DocsBlockType, options: T[]): T[] {
  if (blockType === 'table') return options.filter((o) => o.type === 'database' && !o.linked);
  if (!TURNABLE.has(blockType)) return [];
  return options;
}
