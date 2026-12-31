/**
 * "Reemplazar texto por emojis" mientras escribís, como WhatsApp Web (Ajustes › Chats): ":)" → 🙂. Lo usan los
 * composers de Lines (components/groups/ChatThread.tsx) e Inbox (components/inbox/wa/WaConversation.tsx → WaComposer)
 * con el ajuste prendido (lib/chat-display.ts emojiReplace). Puro: se prueba en tests/unit/emoticons.test.ts.
 *
 * Dos clases:
 * - Los que terminan en un signo (":)", ";)", "(y)") cambian apenas se escriben: nada que siga los cambia de sentido.
 * - Los que terminan en letra o número (":D", ":P", "<3") cambian con el espacio o el renglón que viene después: así
 *   ":do" sigue buscando el emoji por nombre (emoji-suggest.ts) y "<30" queda como está.
 * Siempre al principio o después de un espacio: "10:30", "http://", "f(x)" o "a:)" no se tocan.
 */

const NOW: ReadonlyArray<readonly [string, string]> = [
  [":')", '😂'],
  [":'(", '😢'],
  [':-)', '🙂'],
  [':)', '🙂'],
  [':-(', '🙁'],
  [':(', '🙁'],
  [';-)', '😉'],
  [';)', '😉'],
  ['(y)', '👍'],
  ['(Y)', '👍'],
  ['(n)', '👎'],
  ['(N)', '👎'],
];

const ON_SPACE: ReadonlyArray<readonly [string, string]> = [
  [':-D', '😀'],
  [':D', '😀'],
  [':-P', '😛'],
  [':P', '😛'],
  [':p', '😛'],
  [':-O', '😮'],
  [':O', '😮'],
  [':o', '😮'],
  [':-*', '😘'],
  [':*', '😘'],
  ['xD', '😆'],
  ['XD', '😆'],
  ['</3', '💔'],
  ['<3', '❤️'],
];

/** Al principio del texto o después de un espacio o renglón. */
function standsAlone(text: string, start: number): boolean {
  return start === 0 || /\s/.test(text[start - 1]);
}

/**
 * Si lo recién escrito (justo antes del cursor) es un emoticón, el texto con el emoji y dónde queda el cursor.
 * null: no hay nada que reemplazar.
 */
export function replaceEmoticon(text: string, caret: number): { text: string; caret: number } | null {
  const at = Math.max(0, Math.min(caret, text.length));
  const before = text.slice(0, at);
  for (const [from, to] of NOW) {
    const start = before.length - from.length;
    if (start >= 0 && before.endsWith(from) && standsAlone(before, start)) {
      return { text: before.slice(0, start) + to + text.slice(at), caret: start + to.length };
    }
  }
  const last = before.slice(-1);
  if (!last || !/\s/.test(last)) return null;
  const head = before.slice(0, -1);
  for (const [from, to] of ON_SPACE) {
    const start = head.length - from.length;
    if (start >= 0 && head.endsWith(from) && standsAlone(head, start)) {
      return { text: head.slice(0, start) + to + last + text.slice(at), caret: start + to.length + last.length };
    }
  }
  return null;
}

/**
 * Para el onChange de un composer: con el ajuste prendido y algo escrito a mano (no pegado ni borrado), reemplaza el
 * emoticón en el mismo campo, deja el cursor en su lugar y devuelve el texto nuevo. Sin cambio devuelve el de siempre.
 */
export function typedEmoticon(el: HTMLTextAreaElement | HTMLInputElement, inputType: string | undefined, on: boolean): string {
  const value = el.value;
  if (!on || !inputType || !/^insert(Text|LineBreak|Paragraph)$/.test(inputType)) return value;
  const next = replaceEmoticon(value, el.selectionStart ?? value.length);
  if (!next) return value;
  el.value = next.text;
  el.setSelectionRange(next.caret, next.caret);
  return next.text;
}
