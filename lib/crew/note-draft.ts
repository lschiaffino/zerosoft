/**
 * Crew: una nota del diff que estás escribiendo no se pierde por accidente. Con algo escrito que no está guardado, el
 * primer Esc avisa y el segundo lo descarta, y el + de otra línea no reemplaza la nota abierta (Cancelar sigue
 * descartando de una).
 */

/** ¿Hay algo escrito que se perdería al cerrar? Texto no vacío y distinto de la nota guardada (`original`). */
export function noteDirty(draft: string, original: string | null | undefined): boolean {
  const text = draft.trim();
  return !!text && text !== (original ?? '').trim();
}
