/**
 * Ediciones anteriores de un mensaje de WhatsApp (Lines: groups_messages, Inbox: inbox_messages). Cada edición, la
 * que llega de WhatsApp o la que se hace desde zerosoft, guarda el texto que había antes con su hora en la columna
 * `edit_history` (JSON, solo se agrega). Se escribe en el mismo UPDATE que cambia el texto: sin escrituras de más.
 *
 * Las ve quien ve el mensaje (como el texto de uno borrado) y no salen a ningún otro lado: la búsqueda indexa solo el
 * texto de ahora. Un mensaje editado antes de esto no tiene versiones guardadas: muestra "Editado" sin la lista.
 */

/** Cuántas versiones anteriores se guardan por mensaje (las más viejas se caen). */
export const EDIT_HISTORY_MAX = 20;
/** Largo máximo de cada versión guardada. */
export const EDIT_VERSION_MAX_CHARS = 8000;

export interface EditVersion {
  body: string;
  /** Cuándo quedó escrito ese texto (el envío, o la edición anterior). */
  at: string;
}

const BASE = (col: string) => `(CASE WHEN json_valid(${col}) THEN ${col} ELSE '[]' END)`;

/**
 * La expresión SQL que, dentro de un `UPDATE … SET edit_history = <esto>, body = ?`, agrega el texto de antes (el
 * `body` de la fila antes del UPDATE: en SQLite el lado derecho de SET lee la fila vieja) con la hora `atExpr`. Si
 * ya hay EDIT_HISTORY_MAX, se cae la más vieja. Un texto vacío (un adjunto sin pie) no se guarda.
 */
export function appendEditHistorySql(atExpr: string, col = 'edit_history', bodyCol = 'body'): string {
  const ins = `json_insert(${BASE(col)}, '$[' || json_array_length(${BASE(col)}) || ']', json_object('body', substr(${bodyCol}, 1, ${EDIT_VERSION_MAX_CHARS}), 'at', ${atExpr}))`;
  return `(CASE WHEN COALESCE(${bodyCol}, '') = '' THEN ${col} WHEN json_array_length(${BASE(col)}) >= ${EDIT_HISTORY_MAX} THEN json_remove(${ins}, '$[0]') ELSE ${ins} END)`;
}

/** Las versiones guardadas, de la más vieja a la más nueva (tolera JSON roto o filas sin la columna). */
export function parseEditHistory(raw: string | null | undefined): EditVersion[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    return list
      .filter((v): v is { body: unknown; at: unknown } => !!v && typeof v === 'object')
      .map((v) => ({ body: String(v.body ?? ''), at: String(v.at ?? '') }))
      .filter((v) => v.body)
      .slice(-EDIT_HISTORY_MAX);
  } catch {
    return [];
  }
}
