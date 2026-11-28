/**
 * "Leer más" en los mensajes largos (Lines e Inbox), como WhatsApp Web: un texto muy largo se muestra cortado
 * con "…" y un botón que lo abre entero. Sin React ni DOM: lo usa LongText y los tests.
 */

/** Desde cuántos caracteres o renglones se corta un mensaje. */
export const READ_MORE_MAX_CHARS = 1100;
export const READ_MORE_MAX_LINES = 24;
/** Hasta dónde se muestra un mensaje cortado. */
export const READ_MORE_KEEP_CHARS = 900;
export const READ_MORE_KEEP_LINES = 18;

/** Evento que expande un mensaje cortado (lo manda quien salta a ese mensaje: una cita, un fijado, la búsqueda). */
export const READ_MORE_OPEN_EVENT = 'wa-read-more-open';

/**
 * Dónde cortar `text`, o null si entra entero. Corta en un espacio o salto de línea (nunca en medio de una
 * palabra, una mención o un link) y nunca adentro de un bloque ``` (corta antes de que empiece).
 */
export function readMoreCut(text: string): number | null {
  const lines = text.split('\n').length;
  if (text.length <= READ_MORE_MAX_CHARS && lines <= READ_MORE_MAX_LINES) return null;
  let end = Math.min(text.length, READ_MORE_KEEP_CHARS);
  // Renglones: hasta el salto número READ_MORE_KEEP_LINES.
  let nl = -1;
  for (let i = 0; i < READ_MORE_KEEP_LINES; i++) {
    nl = text.indexOf('\n', nl + 1);
    if (nl < 0) break;
  }
  if (nl >= 0 && nl < end) end = nl;
  // En un espacio, salvo que la primera palabra ya sea más larga que lo que entra.
  if (end < text.length && !/\s/.test(text[end])) {
    const back = text.slice(0, end).search(/\s\S*$/);
    if (back > 0) end = back;
  }
  // Adentro de un bloque ``` (cantidad impar de marcas antes del corte): antes del bloque.
  const fences = [...text.slice(0, end).matchAll(/```/g)];
  if (fences.length % 2 === 1) end = fences[fences.length - 1].index ?? 0;
  end = text.slice(0, end).trimEnd().length;
  return end > 0 ? end : null;
}
