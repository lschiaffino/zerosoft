/**
 * El orden del menú de un mensaje (la flecha, el clic derecho o el toque largo), el mismo en Lines
 * (components/groups/ChatThread.tsx) e Inbox (components/inbox/wa/WaConversation.tsx), como WhatsApp Web:
 *
 *   info, responder, reaccionar, descargar, destacar, fijar, reenviar, copiar, copiar foto, editar, sticker a favoritos
 *   | responder en privado, mensaje a quien lo mandó
 *   | reportar, borrar (un ítem; el diálogo elige para mí o para todos, components/groups/wa/DeleteMessageDialog.tsx), seleccionar
 *   | lo del equipo (ticket, tarea), solo en Lines.
 *
 * Cada app arma los ítems que corresponden al mensaje; esto los ordena y pone las rayas entre secciones, así las dos
 * apps no se separan con el tiempo. Un ítem con una clave que no está en la lista queda al final, en su orden.
 */

const SECTIONS: readonly (readonly string[])[] = [
  ['retry', 'info', 'reply', 'react', 'download', 'star', 'pin', 'forward', 'copy', 'copyImage', 'edit', 'stickerFav'],
  ['replyPrivately', 'messageSender'],
  ['report', 'hide', 'delete', 'deleteAll', 'select'],
  ['ticket', 'task'],
];

const RANK = new Map<string, { section: number; i: number }>();
SECTIONS.forEach((keys, section) => keys.forEach((key, i) => RANK.set(key, { section, i })));

export function orderMessageMenu<T extends { key: string; divider?: boolean }>(items: readonly T[]): T[] {
  const rank = (key: string) => RANK.get(key) ?? { section: SECTIONS.length, i: 0 };
  const sorted = items
    .map((it, at) => ({ it, at, r: rank(it.key) }))
    .sort((a, b) => a.r.section - b.r.section || a.r.i - b.r.i || a.at - b.at);
  return sorted.map(({ it, r }, n) => {
    const divider = n > 0 && sorted[n - 1].r.section !== r.section;
    return { ...it, divider: divider || undefined };
  });
}
