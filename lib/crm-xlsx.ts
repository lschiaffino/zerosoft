/**
 * Import de Excel del CRM (.xlsx, como el import de HubSpot): el navegador abre el archivo acá y cada hoja sale
 * como la misma tabla de texto que arma el CSV (primera fila = encabezados), así el mapeo de columnas, el
 * historial, el archivo de errores y deshacer son los mismos (components/crm/ImportPanel.tsx).
 *
 * Sin dependencias: el ZIP se lee con lib/zip-browser.ts y el XML con expresiones acotadas a lo que escribe Excel
 * (filas, celdas, textos compartidos, estilos). Las fórmulas no se evalúan: vale el último resultado que guardó
 * Excel. Las fechas seriales pasan a 'YYYY-MM-DD' (o 'YYYY-MM-DD HH:MM[:SS]') con cuentas en UTC, sin corrimiento
 * por zona horaria; los booleanos a TRUE/FALSE, como los exporta Excel a CSV; los números a su forma corta.
 *
 * Todo tiene tope: el archivo, lo descomprimido (contando bytes reales, contra un ZIP bomba), las entradas del
 * ZIP, las filas y las columnas. El .xls viejo (binario) y los .xlsx con contraseña no se leen: se avisa que
 * hay que guardarlos como .xlsx o CSV.
 */

import { readZipEntries, readZipEntry, type ZipEntry } from './zip-browser';

/** Tope del archivo elegido. */
export const XLSX_MAX_FILE = 20 * 1024 * 1024;
/** Tope de cada parte descomprimida (una hoja, los textos compartidos). */
const MAX_PART = 64 * 1024 * 1024;
/** Tope de todo lo descomprimido en una sesión de lectura. */
const MAX_TOTAL = 160 * 1024 * 1024;
const MAX_ENTRIES = 5000;
/** Filas de datos que acepta el import (app/api/crm/import). */
export const XLSX_MAX_ROWS = 5000;
/** Columnas que guarda el historial (app/api/crm/import). */
export const XLSX_MAX_COLS = 500;
/** Largo de una celda que guarda el historial. */
const MAX_CELL = 20000;

export type XlsxError =
  /** .xls viejo o .xlsx con contraseña (archivo compuesto de Office). */
  | 'legacy'
  /** Otro formato (.xlsb, un ZIP cualquiera, un archivo roto). */
  | 'invalid'
  /** Pasa el tope del archivo o de lo descomprimido. */
  | 'too_big'
  /** Más de XLSX_MAX_ROWS filas de datos. */
  | 'too_many_rows'
  /** Datos más allá de la columna XLSX_MAX_COLS. */
  | 'too_many_cols'
  /** La hoja no tiene encabezados y al menos una fila. */
  | 'empty';

export interface XlsxBook {
  /** Las hojas de cálculo visibles, en el orden del libro. */
  sheets: string[];
  /** La tabla de una hoja (encabezados + filas), sin filas vacías y con todas las filas del mismo ancho. */
  read(index: number): Promise<{ ok: true; rows: string[][] } | { ok: false; error: XlsxError }>;
}

/** Qué es el archivo por sus primeros bytes. */
export function spreadsheetKind(b: Uint8Array): 'zip' | 'cfb' | null {
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'zip';
  const cfb = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  if (b.length >= 8 && cfb.every((x, i) => b[i] === x)) return 'cfb';
  return null;
}

/** ¿El nombre o el tipo dicen que es una planilla de Excel? (El CSV se lee como texto.) */
export function isSpreadsheetFile(name: string, type = ''): boolean {
  return /\.(xlsx|xlsm|xls|xltx)$/i.test(name) || /spreadsheetml|ms-excel/i.test(type);
}

// ---------- XML ----------

const ENTITY: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

/** Texto de XML → texto: entidades y los _xHHHH_ con que Excel guarda caracteres de control. */
export function xmlText(s: string): string {
  return s
    .replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
      }
      return ENTITY[e.toLowerCase()] ?? m;
    })
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
}

function attrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    // Sin prefijo de espacio de nombres ("r:id" → también "id" si no hay otro).
    const value = xmlText(m[2] ?? m[3] ?? '');
    out[m[1]] = value;
    const local = m[1].includes(':') ? m[1].slice(m[1].indexOf(':') + 1) : null;
    if (local && !(local in out)) out[local] = value;
  }
  return out;
}

/** Elementos `<tag …>…</tag>` o `<tag …/>`, con o sin prefijo de espacio de nombres. */
function elements(xml: string, tag: string): Array<{ attrs: string; body: string }> {
  const re = new RegExp(`<(?:[\\w.-]+:)?${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:[\\w.-]+:)?${tag}\\s*>)`, 'g');
  return Array.from(xml.matchAll(re), (m) => ({ attrs: m[1] ?? '', body: m[2] ?? '' }));
}

/** El texto de un <si> o un <is>: los <t> (sueltos o de cada parte con formato), sin la guía fonética (<rPh>). */
function richText(body: string): string {
  const clean = body.replace(/<(?:[\w.-]+:)?rPh\b[\s\S]*?<\/(?:[\w.-]+:)?rPh\s*>/g, '');
  let out = '';
  for (const t of elements(clean, 't')) out += xmlText(t.body);
  return out;
}

// ---------- Números y fechas ----------

/** numFmtId de Excel que son fechas u horas sin estar en styles.xml. */
const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

export type DateKind = 'date' | 'datetime' | 'time' | null;

/** Qué muestra un formato de número: una fecha, una fecha con hora, una hora o nada de eso. */
export function formatDateKind(code: string): DateKind {
  const s = code
    // Textos literales, caracteres escapados y los colores o condiciones entre corchetes.
    .replace(/"[^"]*"/g, '')
    .replace(/\\./g, '')
    .replace(/\[(?![hms]+\])[^\]]*\]/gi, '')
    // Solo la primera sección (positivos).
    .split(';')[0]
    .toLowerCase();
  if (s === 'general' || /^[#0.,\s%e+-]*$/.test(s) || s.includes('@')) return null;
  // Sin la marca AM/PM (su "m" no es un mes).
  const t = s.replace(/a\/p|am\/pm/g, '');
  const hasTime = /[hs]/.test(t);
  // "m" sola es mes si no hay horas ("mmmm"); con horas ("mm:ss") son minutos.
  const hasDate = /[dy]/.test(t) || (/m/.test(t) && !hasTime);
  if (hasDate && hasTime) return 'datetime';
  if (hasDate) return 'date';
  if (hasTime) return 'time';
  return null;
}

const DAY_MS = 86_400_000;
const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Número serial de Excel → fecha/hora en texto, en UTC (lo que se ve en la celda, sin zona). */
export function serialToText(serial: number, kind: Exclude<DateKind, null>, date1904 = false): string {
  // Al segundo más cercano: 14:29:59.9999 en Excel es 14:30:00.
  const totalSec = Math.round(serial * 86400);
  const days = Math.floor(totalSec / 86400);
  const secs = totalSec - days * 86400;
  const hh = Math.floor(secs / 3600);
  const mm = Math.floor((secs % 3600) / 60);
  const ss = secs % 60;
  const time = `${pad(hh)}:${pad(mm)}${ss ? `:${pad(ss)}` : ''}`;
  if (kind === 'time' && days === 0) return time;
  // 1900: el día 1 es 1900-01-01 y Excel cuenta un 29 de febrero de 1900 que no existió (el 60).
  const base = date1904 ? Date.UTC(1904, 0, 1) : days < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30);
  const d = new Date(base + days * DAY_MS);
  const ymd = `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return kind === 'date' || (kind === 'datetime' && secs === 0) ? ymd : `${ymd} ${time}`;
}

/** Número de Excel → su forma corta (15 cifras, como Excel), sin el ruido de coma flotante. */
export function numberText(raw: string): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw.trim();
  if (Number.isSafeInteger(n)) return String(n);
  return String(Number(n.toPrecision(15)));
}

/** Celda con fecha ISO (t="d") → el mismo texto que una fecha serial. */
function isoDateText(raw: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(raw.trim());
  if (!m) return raw.trim();
  if (!m[2] || (m[2] === '00' && m[3] === '00' && (!m[4] || m[4] === '00'))) return m[1];
  return `${m[1]} ${m[2]}:${m[3]}${m[4] && m[4] !== '00' ? `:${m[4]}` : ''}`;
}

/** "B12" → 1 (columna desde 0). -1 si no es una referencia. */
export function columnIndex(ref: string): number {
  const m = /^\$?([A-Za-z]{1,3})\$?\d*$/.exec(ref);
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

// ---------- Libro ----------

const decoder = new TextDecoder();

function resolveTarget(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

function relsPath(part: string): string {
  const i = part.lastIndexOf('/');
  return `${part.slice(0, i + 1)}_rels/${part.slice(i + 1)}.rels`;
}

/** Abre un .xlsx. Error si no es uno que se pueda leer. */
export async function openXlsx(bytes: Uint8Array): Promise<{ ok: true; book: XlsxBook } | { ok: false; error: XlsxError }> {
  if (bytes.byteLength > XLSX_MAX_FILE) return { ok: false, error: 'too_big' };
  const kind = spreadsheetKind(bytes);
  if (kind === 'cfb') return { ok: false, error: 'legacy' };
  if (kind !== 'zip') return { ok: false, error: 'invalid' };
  const entries = readZipEntries(bytes, MAX_ENTRIES);
  if (!entries) return { ok: false, error: 'invalid' };
  const byName = new Map<string, ZipEntry>();
  for (const e of entries) byName.set(e.name.toLowerCase(), e);

  let budget = MAX_TOTAL;
  /** Por qué no se pudo leer la última parte que faltó: pasó el tope o estaba rota (o no está). */
  let overBudget = false;
  async function part(name: string): Promise<string | null> {
    const entry = byName.get(name.replace(/^\/+/, '').toLowerCase());
    if (!entry) return null;
    const res = await readZipEntry(bytes, entry, Math.min(MAX_PART, budget));
    if (!res.ok) {
      overBudget = res.error === 'too_big';
      return null;
    }
    budget -= res.data.byteLength;
    return decoder.decode(res.data);
  }
  async function rels(owner: string): Promise<Array<Record<string, string>>> {
    const xml = await part(relsPath(owner));
    return xml ? elements(xml, 'Relationship').map((r) => attrs(r.attrs)) : [];
  }

  const rootRels = await rels('');
  const wbTarget = rootRels.find((r) => /\/officeDocument$/.test(r.Type ?? ''))?.Target ?? 'xl/workbook.xml';
  const wbPath = resolveTarget('', wbTarget);
  const wbXml = await part(wbPath);
  if (!wbXml) return { ok: false, error: overBudget ? 'too_big' : 'invalid' };
  const wbRels = await rels(wbPath);
  const relById = new Map(wbRels.map((r) => [r.Id, r]));

  const prMatch = elements(wbXml, 'workbookPr')[0];
  const date1904 = prMatch ? /^(1|true)$/i.test(attrs(prMatch.attrs).date1904 ?? '') : false;

  const sheets: Array<{ name: string; path: string }> = [];
  for (const s of elements(wbXml, 'sheet')) {
    const a = attrs(s.attrs);
    if (a.state === 'hidden' || a.state === 'veryHidden') continue;
    const rel = relById.get(a['r:id'] ?? a.id ?? '');
    // Solo hojas de cálculo (no gráficos ni macros).
    if (!rel || !/\/worksheet$/.test(rel.Type ?? '')) continue;
    sheets.push({ name: a.name ?? '', path: resolveTarget(wbPath, rel.Target ?? '') });
  }
  if (!sheets.length) return { ok: false, error: 'invalid' };

  // Textos compartidos y estilos: una vez, cuando se lee la primera hoja.
  let shared: string[] | null = null;
  let styleKinds: DateKind[] | null = null;
  async function loadCommon(): Promise<boolean> {
    if (shared && styleKinds) return true;
    const ssRel = wbRels.find((r) => /\/sharedStrings$/.test(r.Type ?? ''));
    const ssXml = ssRel ? await part(resolveTarget(wbPath, ssRel.Target ?? '')) : '';
    if (ssXml === null) return false;
    shared = elements(ssXml, 'si').map((si) => richText(si.body));
    const stRel = wbRels.find((r) => /\/styles$/.test(r.Type ?? ''));
    const stXml = stRel ? await part(resolveTarget(wbPath, stRel.Target ?? '')) : '';
    if (stXml === null) return false;
    const custom = new Map<number, string>();
    for (const f of elements(stXml, 'numFmt')) {
      const a = attrs(f.attrs);
      custom.set(Number(a.numFmtId), a.formatCode ?? '');
    }
    const xfs = elements(stXml, 'cellXfs')[0]?.body ?? '';
    styleKinds = elements(xfs, 'xf').map((xf) => {
      const id = Number(attrs(xf.attrs).numFmtId ?? 0);
      const code = custom.get(id);
      if (code !== undefined) return formatDateKind(code);
      if (!BUILTIN_DATE.has(id)) return null;
      if (id >= 18 && id <= 21) return 'time';
      if (id === 45 || id === 46 || id === 47) return 'time';
      return id === 22 ? 'datetime' : 'date';
    });
    return true;
  }

  function cellText(a: Record<string, string>, body: string): string {
    const t = a.t ?? 'n';
    if (t === 'inlineStr') {
      const is = elements(body, 'is')[0];
      return is ? richText(is.body) : '';
    }
    const vEl = elements(body, 'v')[0];
    const v = vEl ? xmlText(vEl.body) : '';
    if (t === 's') return shared?.[Number(v)] ?? '';
    if (t === 'str') return v;
    if (t === 'b') return v === '' ? '' : v === '1' || v.toLowerCase() === 'true' ? 'TRUE' : 'FALSE';
    if (t === 'e') return '';
    if (t === 'd') return isoDateText(v);
    if (v.trim() === '') return '';
    const kind = styleKinds?.[Number(a.s ?? 0)] ?? null;
    const n = Number(v);
    if (kind && Number.isFinite(n) && n >= 0 && n < 2958466) return serialToText(n, kind, date1904);
    return numberText(v);
  }

  return {
    ok: true,
    book: {
      sheets: sheets.map((s) => s.name),
      async read(index) {
        const sheet = sheets[index];
        if (!sheet) return { ok: false, error: 'invalid' };
        if (!(await loadCommon())) return { ok: false, error: overBudget ? 'too_big' : 'invalid' };
        const xml = await part(sheet.path);
        if (xml === null) return { ok: false, error: overBudget ? 'too_big' : 'invalid' };
        const data = elements(xml, 'sheetData')[0]?.body ?? '';
        const table: string[][] = [];
        let width = 0;
        for (const row of elements(data, 'row')) {
          const cells: string[] = [];
          let next = 0;
          let filled = false;
          for (const c of elements(row.body, 'c')) {
            const a = attrs(c.attrs);
            const col = a.r ? columnIndex(a.r) : next;
            next = (col < 0 ? next : col) + 1;
            if (col < 0) continue;
            let text = cellText(a, c.body);
            if (!text.trim()) continue;
            if (col >= XLSX_MAX_COLS) return { ok: false, error: 'too_many_cols' };
            if (text.length > MAX_CELL) text = text.slice(0, MAX_CELL);
            while (cells.length < col) cells.push('');
            cells[col] = text;
            filled = true;
          }
          // Filas en blanco (en el medio o al final, también las que solo tienen formato): afuera.
          if (!filled) continue;
          // Encabezados + XLSX_MAX_ROWS filas de datos.
          if (table.length > XLSX_MAX_ROWS) return { ok: false, error: 'too_many_rows' };
          table.push(cells);
          width = Math.max(width, cells.length);
        }
        if (table.length < 2) return { ok: false, error: 'empty' };
        for (const r of table) while (r.length < width) r.push('');
        return { ok: true, rows: table };
      },
    },
  };
}
