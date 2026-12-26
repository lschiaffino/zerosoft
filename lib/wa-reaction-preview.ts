/**
 * La última reacción en la fila de la lista, como WhatsApp: cuando lo último que pasó en el chat es una reacción,
 * la fila dice "Reaccionaste con 👍 a "…"" o "Ana reaccionó con 👍 a "…"" en lugar del último mensaje. No sube el
 * chat en la lista ni suma no leídos; el próximo mensaje la tapa, y sacar esa reacción la saca de la fila.
 *
 * Se guarda aparte de la vista previa (groups_chats.last_reaction, inbox_threads.last_reaction), así lo que lee la
 * vista previa guardada (búsqueda, resúmenes, la API) no cambia. Lines e Inbox usan las mismas funciones.
 *
 * Lo guardado lleva quién reaccionó (`by`: teléfono o "me") solo para saber si la que se saca es esa; al navegador
 * va lo que se muestra (emoji, si fue la cuenta, el nombre y el mensaje), nunca el teléfono.
 */

/** Lo que se guarda en la columna last_reaction (JSON). */
export interface StoredLastReaction {
  /** Emoji. */
  e: string;
  /** Quién: "me" para la cuenta (la línea, el teléfono o alguien del equipo desde la app), si no su teléfono o id. */
  by: string;
  /** Nombre de quien reaccionó (vacío si WhatsApp no lo mandó o fue la cuenta). */
  n: string;
  /** Texto del mensaje al que reaccionó, en una línea y corto (vacío si no tiene texto). */
  q: string;
  /** Tipo del mensaje sin texto (image, video, voice, sticker, document...) para decir "Foto" en su lugar. */
  k: string;
  /** Si el mensaje al que reaccionó es de la cuenta. */
  om: boolean;
  /** Cuándo. */
  at: string;
}

/** Lo que va a la fila de la lista. */
export interface LastReactionDto {
  emoji: string;
  /** Reaccionó la cuenta ("Reaccionaste"). */
  me: boolean;
  /** Nombre de quien reaccionó, en grupos (vacío en 1:1 o si no se sabe). */
  name: string;
  /** Texto del mensaje (con sus marcas de formato; la fila las saca). */
  quote: string;
  /** Tipo del mensaje cuando no tiene texto. */
  kind: string;
}

const QUOTE_MAX = 80;

/** El texto del mensaje en una línea, corto, como lo cita WhatsApp en la fila. */
export function reactionQuote(body: string): string {
  const text = String(body ?? '').replace(/\s+/g, ' ').trim();
  return text.length > QUOTE_MAX ? `${text.slice(0, QUOTE_MAX - 1).trimEnd()}…` : text;
}

export function parseLastReaction(raw: string | null | undefined): StoredLastReaction | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (typeof o.e !== 'string' || !o.e || typeof o.at !== 'string' || typeof o.by !== 'string') return null;
    return {
      e: o.e.slice(0, 32),
      by: o.by.slice(0, 80),
      n: typeof o.n === 'string' ? o.n.slice(0, 120) : '',
      q: typeof o.q === 'string' ? o.q.slice(0, QUOTE_MAX + 1) : '',
      k: typeof o.k === 'string' ? o.k.slice(0, 20) : '',
      om: o.om === true,
      at: o.at,
    };
  } catch {
    return null;
  }
}

/** La hora en el formato de toISOString (con milisegundos), así se compara bien como texto; null si no es una hora. */
function isoOf(v: string): string | null {
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

export interface ReactionChange {
  /** Emoji nuevo, o vacío si la sacó. */
  emoji: string;
  /** "me" para la cuenta, si no el teléfono o id de quien reaccionó. */
  by: string;
  name: string;
  at: string;
  /** El mensaje al que reaccionó. */
  target: { body: string; kind: string; fromMe: boolean };
}

/**
 * Qué guardar después de una reacción: el JSON nuevo, null para borrar lo guardado, o undefined si no cambia.
 *
 * - Una reacción puesta pasa a ser la última si no es más vieja que el último mensaje ni que la guardada (un
 *   reintento que llega tarde no pisa nada).
 * - Sacar una reacción borra la guardada solo si es de esa misma persona; la de otra queda.
 */
export function nextLastReaction(currentRaw: string | null | undefined, change: ReactionChange, lastMessageAt: string | null | undefined): string | null | undefined {
  const current = parseLastReaction(currentRaw);
  const at = isoOf(change.at);
  if (!at) return undefined;
  if (!change.emoji) return current && current.by === change.by ? null : undefined;
  if (lastMessageAt && at < (isoOf(lastMessageAt) ?? lastMessageAt)) return undefined;
  if (current && at < current.at) return undefined;
  const quote = reactionQuote(change.target.body);
  const stored: StoredLastReaction = {
    e: change.emoji.slice(0, 32),
    by: change.by.slice(0, 80),
    n: change.by === 'me' ? '' : String(change.name ?? '').trim().slice(0, 120),
    q: quote,
    k: quote ? '' : String(change.target.kind ?? '').slice(0, 20),
    om: change.target.fromMe,
    at,
  };
  return JSON.stringify(stored);
}

/**
 * La reacción para la fila, o null si no va: no hay, o llegó un mensaje después (la fila muestra ese mensaje).
 * `group`: en un 1:1 no hace falta el nombre ("Reaccionó con 👍").
 */
export function lastReactionDto(raw: string | null | undefined, lastMessageAt: string | null | undefined, group: boolean): LastReactionDto | null {
  const r = parseLastReaction(raw);
  if (!r) return null;
  if (lastMessageAt && r.at < (isoOf(lastMessageAt) ?? lastMessageAt)) return null;
  const me = r.by === 'me';
  return { emoji: r.e, me, name: me || !group ? '' : r.n, quote: r.q, kind: r.q ? '' : r.k };
}

/** `{ lastReaction }` para el DTO de la fila, o nada si no va. */
export function lastReactionField(raw: string | null | undefined, lastMessageAt: string | null | undefined, group: boolean): { lastReaction?: LastReactionDto } {
  const r = lastReactionDto(raw, lastMessageAt, group);
  return r ? { lastReaction: r } : {};
}
