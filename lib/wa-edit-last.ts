/**
 * Lines e Inbox: flecha arriba con el campo vacío edita tu último mensaje, como en WhatsApp Web.
 *
 * Solo el último propio: si ya no se puede editar (pasaron los 15 minutos, es una foto, todavía se está mandando),
 * la flecha no hace nada. No va a buscar uno más viejo que sí se pueda: sería editar por sorpresa otro mensaje.
 */
export function lastOwnEditable<T>(messages: readonly T[], isOwn: (m: T) => boolean, canEdit: (m: T) => boolean): T | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (isOwn(m)) return canEdit(m) ? m : null;
  }
  return null;
}

/** ¿Es la flecha arriba sola (sin modificadores, sin estar componiendo un carácter)? */
export function isPlainArrowUp(e: { key: string; shiftKey: boolean; altKey: boolean; metaKey: boolean; ctrlKey: boolean; isComposing?: boolean }): boolean {
  return e.key === 'ArrowUp' && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && !e.isComposing;
}
