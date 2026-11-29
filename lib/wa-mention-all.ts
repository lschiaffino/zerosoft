/**
 * "@all" en grupos de WhatsApp (Lines e Inbox): menciona a todo el grupo, como
 * el "@all" de WhatsApp. En el texto queda "@all" (o la palabra del idioma,
 * "@todos" en español y portugués) y al servidor de WhatsApp va una marca
 * aparte: Evolution la manda como mención de cada participante
 * (mentionsEveryOne) y WAHA con mentions: ['all']. La Cloud API de Meta no
 * tiene grupos, así que ahí no se ofrece (ProviderCaps.mentionAll).
 *
 * En la lista de menciones de un mensaje va como el id "all", primero.
 * Puro (lo usan el servidor, las pantallas y los tests).
 */

/** El id de "todos" en la lista de menciones de un mensaje. */
export const MENTION_ALL = 'all';

/** Las palabras que mencionan a todos, en cualquier idioma: "all" y "todos" (el campo y el envío a varios chats aceptan las dos). */
export const MENTION_ALL_WORDS = ['all', 'todos'] as const;

/** La palabra que escribe el campo al elegir "todos" en la lista. */
export function mentionAllWord(locale: string | null | undefined): string {
  const l = String(locale ?? '')
    .slice(0, 2)
    .toLowerCase();
  return l === 'es' || l === 'pt' ? 'todos' : 'all';
}

// Palabra entera: ni "@allison" ni "@all-hands" ("-" seguido de una letra o un número sigue siendo la misma palabra).
// Los mismos bordes que el campo (lib/crm-mentions.ts boundaryBefore/boundaryAfter), así el envío a varios chats y el
// chat reconocen lo mismo (tests/unit/wa-mention-all.test.ts los compara). Mayúsculas letra por letra, sin la bandera
// `i`: con `iu` "ſ" (s larga) o "K" (Kelvin) contarían como "s" o "k", y el campo no los toma.
const TOKEN = /(^|[^\p{L}\p{N}_.@])@([aA][lL][lL]|[tT][oO][dD][oO][sS])(?![\p{L}\p{N}_@]|[-\u2010\u2011][\p{L}\p{N}])/u;

/** El texto tiene "@all" o "@todos" como palabra (no dentro de un email ni de otra palabra). */
export function hasMentionAllToken(text: string): boolean {
  return !!text && text.includes('@') && TOKEN.test(text);
}

/**
 * El texto sin "@all"/"@todos" (para un chat 1:1 de un envío a varios: ahí no hay a quién mencionar). Los espacios
 * que quedan de más se juntan; el resto del texto no cambia.
 */
export function dropMentionAllToken(text: string): string {
  if (!hasMentionAllToken(text)) return text;
  // La palabra con la puntuación que la sigue ("@todos, …", "@all: …"), para sacarla entera al principio de un renglón.
  const all = new RegExp(`${TOKEN.source}([ \\t]*[,:;])?`, 'gu');
  const out = text.replace(all, (whole: string, before: string, _w: string, punct: string | undefined, at: number, src: string) => {
    // Al principio del texto o de un renglón: sin la palabra ni su puntuación ("@todos, mañana" → "mañana").
    if (before === '' || before === '\n') return before;
    const next = src[at + whole.length] ?? '';
    // En el medio, sin la palabra ni el espacio que la separaba ("Hola @all, mañana" → "Hola, mañana").
    if (/[ \t]/.test(before) && (punct || next === '' || /[\s.!?)]/.test(next))) return punct ? punct.trim() : '';
    return before + (punct ?? '');
  });
  return out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+(\n|$)/g, '$1')
    .replace(/(^|\n)[ \t]+/g, '$1');
}

/**
 * Las menciones de un envío a varios chats: solo "@all" (cada grupo tiene otra gente, pero "todos" vale en
 * cualquiera). `picks` ya limpias (cleanWaMentionPicks).
 */
export function onlyMentionAll<T extends { phone: string }>(picks: T[]): T[] {
  return picks.filter((p) => p.phone === MENTION_ALL).slice(0, 1);
}

/** La lista de menciones partida: si menciona a todos y los teléfonos (o lids) sueltos. */
export function splitMentionAll(mentions: ReadonlyArray<string> | null | undefined): { all: boolean; ids: string[] } {
  const list = mentions ?? [];
  return { all: list.includes(MENTION_ALL), ids: list.filter((m) => m !== MENTION_ALL) };
}

/**
 * Las menciones como las pide el proveedor: los teléfonos sueltos y, con "@all", la marca de todos (solo si el
 * proveedor la manda; si no, el texto sale igual y avisa solo a los mencionados uno por uno).
 */
export function mentionSendOpts(mentions: ReadonlyArray<string> | null | undefined, caps: { mentionAll: boolean }): { mentions?: string[]; mentionAll?: true } {
  const { all, ids } = splitMentionAll(mentions);
  return { ...(ids.length ? { mentions: ids } : {}), ...(all && caps.mentionAll ? { mentionAll: true as const } : {}) };
}

/** "all" se queda en la lista de menciones a mandar solo si el texto dice "@all" o "@todos" (y es un grupo). */
export function keepMentionAll(raw: unknown, text: string, group: boolean): boolean {
  return group && Array.isArray(raw) && raw.includes(MENTION_ALL) && hasMentionAllToken(text);
}
