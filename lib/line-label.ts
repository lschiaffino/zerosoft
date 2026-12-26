/**
 * Lines: cómo se nombra una línea (un número de WhatsApp) en la pantalla. Puro: lo usan el servidor, la
 * interfaz y los tests, para que el selector, la lista, la cabecera del chat, los filtros y Ajustes digan lo mismo.
 *
 * Orden: el nombre que le puso el workspace; si no tiene uno propio (vacío o el que se ponía solo al crearla,
 * como "WhatsApp"), el teléfono con formato. Al lado van los últimos dígitos ("Lauta ···3736") para distinguir
 * líneas con nombres parecidos. Si todavía no se sabe el teléfono (la línea nunca terminó de vincularse:
 * WhatsApp lo informa al conectar), en vez de los dígitos va "Sin conectar".
 */
import { formatPhoneDisplay } from './crm-calls';
import { maskPhone, maskPhoneText } from './groups-mask';

/**
 * Nombres que la línea recibía sola al crearse sin nombre (lib/groups.ts defaultNumberName): el del proveedor,
 * no el de la línea. Se tratan como "sin nombre". En minúsculas.
 */
const GENERIC_NAMES = new Set(['whatsapp', 'whatsapp cloud api', 'waha', 'evolution api', 'demo number']);

export interface LineLike {
  name?: string | null;
  phone?: string | null;
  /** Estado de la conexión (groups_numbers.status); sin dato, una línea sin teléfono cuenta como sin conectar. */
  status?: string | null;
}

export interface LineLabelOptions {
  /** Quien mira ve los teléfonos enmascarados (GroupsViewer.mask). */
  mask?: boolean;
}

/** El nombre es el que se ponía solo al crear la línea (el del proveedor), no uno que eligió alguien. */
export function isGenericLineName(name: string | null | undefined): boolean {
  return GENERIC_NAMES.has(String(name ?? '').trim().toLowerCase());
}

const digitsOf = (phone: string | null | undefined) => String(phone ?? '').replace(/@.*$/, '').replace(/\D/g, '');

/** Últimos 4 dígitos del teléfono ("···3736"); '' sin teléfono. */
export function lineTail(phone: string | null | undefined): string {
  const d = digitsOf(phone);
  if (!d) return '';
  return d.length > 4 ? `···${d.slice(-4)}` : d;
}

export interface LineLabel {
  /** Nombre propio o, sin uno, el teléfono con formato. '' si no hay ninguno de los dos. */
  name: string;
  /** Los últimos dígitos, cuando el nombre no es ya el teléfono. '' si no hacen falta o no se saben. */
  tail: string;
  /** No se sabe el teléfono y la línea no está conectada: va "Sin conectar" en vez de los dígitos. */
  unconnected: boolean;
}

/** Las partes del nombre de una línea (ver el comentario del archivo). */
export function lineLabel(line: LineLike, opts: LineLabelOptions = {}): LineLabel {
  const raw = String(line.name ?? '').trim();
  const own = raw && !isGenericLineName(raw) ? raw : '';
  const d = digitsOf(line.phone);
  const unconnected = !d && line.status !== 'connected';
  if (opts.mask) {
    // Con los teléfonos ocultos no se muestran dígitos de más: el nombre (con sus números enmascarados) o la máscara.
    return { name: own ? maskPhoneText(own) : maskPhone(d), tail: '', unconnected };
  }
  if (own) return { name: own, tail: lineTail(d), unconnected };
  return { name: d ? formatPhoneDisplay(`+${d}`) : '', tail: '', unconnected };
}

/** Palabras para lo que no sale de los datos (vienen de messages/<locale>/groups.json, lines.unnamedLine y lines.notConnected). */
export interface LineLabelWords {
  unnamed: string;
  unconnected: string;
}

/**
 * El nombre de una línea en una sola cadena: "Lauta ···3736", "+54 9 11 5555-1510", "manu · Sin conectar".
 * Sin `words`, una línea sin nombre ni teléfono queda '' (el que llama pone su respaldo).
 */
export function lineLabelText(line: LineLike, words?: LineLabelWords, opts: LineLabelOptions = {}): string {
  const l = lineLabel(line, opts);
  const name = l.name || words?.unnamed || '';
  if (l.tail) return `${name} ${l.tail}`;
  if (l.unconnected && words) return name ? `${name} · ${words.unconnected}` : words.unconnected;
  return name;
}
