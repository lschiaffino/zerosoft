/**
 * La cita de un mensaje (en la burbuja que responde y arriba del campo de escribir), como WhatsApp Web: un mensaje
 * sin texto propio se cita con el ícono de lo que es y una palabra (Foto, Ubicación) o lo que lo nombra (el archivo,
 * el contacto, la pregunta de la encuesta, el lugar); fotos, videos, GIF y stickers llevan la miniatura a la derecha.
 * Lo usan Lines (components/groups/ChatThread.tsx) e Inbox (components/inbox/wa/WaConversation.tsx).
 */

export type QuoteKind = '' | 'image' | 'video' | 'gif' | 'voice' | 'audio' | 'document' | 'sticker' | 'location' | 'contact' | 'poll' | 'event';

const KINDS: readonly QuoteKind[] = ['image', 'video', 'gif', 'voice', 'audio', 'document', 'sticker', 'location', 'contact', 'poll', 'event'];

export interface QuoteSource {
  /** Tipo del archivo: 'image', 'video', 'voice'... (Inbox) o el kind del archivo (Lines). */
  mediaType?: string | null;
  ptt?: boolean;
  animated?: boolean;
  poll?: { question?: string } | null;
  location?: { name?: string; address?: string } | null;
  contacts?: Array<{ name?: string }> | null;
  /** Evento de WhatsApp (lib/wa-event.ts). */
  waEvent?: { name?: string } | null;
}

/** Qué es el mensaje citado, en el orden de su burbuja: encuesta, evento, ubicación, contacto y, si no, su archivo. */
export function quoteKind(q: QuoteSource): QuoteKind {
  if (q.poll) return 'poll';
  if (q.waEvent) return 'event';
  if (q.location) return 'location';
  if (q.contacts?.length) return 'contact';
  const t = (q.mediaType ?? '').toLowerCase();
  if (t === 'audio' && q.ptt) return 'voice';
  if (t === 'video' && q.animated) return 'gif';
  return (KINDS as readonly string[]).includes(t) ? (t as QuoteKind) : '';
}

/** Lo que nombra al mensaje sin texto: la pregunta, el contacto (y cuántos más) o el lugar. Vacío: va la palabra del tipo. */
export function quoteName(q: QuoteSource): string {
  if (q.poll?.question) return q.poll.question.trim();
  if (q.waEvent?.name) return q.waEvent.name.trim();
  if (q.location) return (q.location.name || q.location.address || '').trim();
  const first = q.contacts?.[0]?.name?.trim();
  if (first) return q.contacts!.length > 1 ? `${first} +${q.contacts!.length - 1}` : first;
  return '';
}

/** Fotos, videos, GIF y stickers llevan miniatura a la derecha de la cita. */
export const quoteHasThumb = (k: QuoteKind) => k === 'image' || k === 'video' || k === 'gif' || k === 'sticker';

/** Hasta cuántos caracteres del texto citado se guardan o se dibujan; lo que entra en la cita lo recorta el CSS (3 líneas). */
export const QUOTE_MAX = 300;

/**
 * El texto de la cita, cortado en `max` caracteres con "…" si era más largo (como WhatsApp Web, que siempre marca
 * que sigue). Sin el "…", un corte que justo entraba en las 3 líneas de la cita se leía como el mensaje entero.
 * Corta por caracteres completos (un emoji no queda partido) y sin espacio antes del "…".
 */
export function quoteSnippet(text: string, max = QUOTE_MAX): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return `${chars.slice(0, max).join('').trimEnd()}…`;
}
