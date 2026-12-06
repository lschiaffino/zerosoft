/**
 * Resumen del día con IA (Lines e Inbox): desde la tarjeta "Hoy" (components/groups/DailyBrief.tsx), un pedido lee los
 * mensajes de hoy de los chats con actividad que quien mira ve y devuelve un panorama corto y, por chat, qué pasó, qué
 * quedó pendiente y el ánimo del contacto.
 *
 * Lo puro: desde cuándo es "hoy", el pedido al modelo (los mensajes van en un bloque de datos que nunca manda, con las
 * reglas de lib/ai-compose.ts), el esquema de la respuesta, la limpieza y el modelo falso de e2e. Qué chats y qué
 * mensajes entran (solo lo que quien mira ve) y a qué modelo se pide: lib/groups-day-digest.ts (Lines) y
 * lib/inbox/day-digest.ts (Inbox). Nada se guarda: la respuesta vuelve a la pantalla de quien la pidió.
 */
import { z } from 'zod';
import { DATA_RULE, fence } from './ai-compose';
import { maskPhoneText } from './groups-mask';
import { SENTIMENTS, cleanName, fitMessages, transcript, type InsightMessage, type Sentiment } from './wa-insights';

/** Cuántos chats entran en un resumen (los de actividad más reciente). */
export const DIGEST_MAX_CHATS = 12;
/** Cuántos mensajes de hoy se leen de cada chat (los más nuevos). */
export const DIGEST_PER_CHAT = 80;
/** Tope de largo de todas las transcripciones juntas (se reparte entre los chats). */
const DIGEST_MAX_TRANSCRIPT = 48_000;

export const digestSchema = z.object({
  overview: z.string().describe('What the day looked like across these chats and what needs attention first. 2 to 4 short sentences.'),
  chats: z
    .array(
      z.object({
        ref: z.string().describe('The id of the chat, exactly as in its [chat cN] marker.'),
        summary: z.string().describe('What happened in this chat today. 1 or 2 short sentences.'),
        pending: z.string().describe('What is still open and who owes it, in one short sentence. Empty if nothing is pending.'),
        sentiment: z.enum(SENTIMENTS).describe("The contact's mood today."),
      }),
    )
    .describe('One item per chat, in the same order.'),
});
export type DigestOutput = z.infer<typeof digestSchema>;

/** Un chat que entra en el pedido, ya con sus mensajes de hoy como los ve quien mira. */
export interface DigestInput {
  id: string;
  name: string;
  group: boolean;
  messages: InsightMessage[];
}

export interface DayDigestChat {
  id: string;
  name: string;
  group: boolean;
  /** Cuántos mensajes de hoy se leyeron. */
  messages: number;
  summary: string;
  pending: string;
  sentiment: Sentiment;
}

export interface DayDigest {
  overview: string;
  chats: DayDigestChat[];
  /** Cuántos chats tuvieron mensajes hoy (puede ser más que los resumidos). */
  total: number;
}

/**
 * El comienzo del día local de quien pide (lo manda la pantalla: la medianoche de hoy en su zona). Tiene que caer
 * entre 26 horas atrás y ahora; si no, se toman las últimas 24 horas.
 */
export function cleanDayStart(raw: unknown, now = new Date()): Date {
  const t = typeof raw === 'string' ? Date.parse(raw) : NaN;
  if (Number.isFinite(t) && t <= now.getTime() && t >= now.getTime() - 26 * 60 * 60 * 1000) return new Date(t);
  return new Date(now.getTime() - 24 * 60 * 60 * 1000);
}

/** El idioma del resumen (el de la página). */
export function digestLocale(raw: unknown): 'en' | 'es' | 'pt' {
  return raw === 'es' || raw === 'pt' ? raw : 'en';
}

/** Lo que entra de cada chat: sus últimos mensajes, con el largo total repartido entre todos. Sin mensajes, afuera. */
export function fitDigest(chats: DigestInput[]): DigestInput[] {
  const share = Math.floor(DIGEST_MAX_TRANSCRIPT / Math.max(1, chats.length));
  return chats.map((c) => ({ ...c, messages: fitMessages(c.messages.slice(-DIGEST_PER_CHAT), share) })).filter((c) => c.messages.length > 0);
}

const LOCALE_NAME: Record<string, string> = { en: 'English', es: 'Spanish', pt: 'Portuguese' };

export function digestInstructions(locale: string): string {
  const lang = LOCALE_NAME[locale] ?? 'English';
  return [
    'You write the end-of-day digest of several WhatsApp chats for the person who handles them. Each chat starts with a marker like [chat c1]. In a transcript, lines marked [us] are the user or their team; lines marked [them] are the contact or other people in the chat, whatever name they use.',
    `Write overview, summary and pending in ${lang}. Plain text, short, no headings, no lists, no emojis.`,
    'overview: what the day looked like and which chats need attention first (name them as they appear in their marker).',
    'For every chat return one item with its ref (c1, c2, ...): summary is what happened today, pending is what is still open and who owes it (empty if nothing), sentiment is the mood of the contact.',
    'Only use what is in the conversations. Never invent facts, prices, dates, names or promises.',
    'Do not use long dashes.',
    DATA_RULE,
  ].join('\n- ');
}

const ref = (i: number) => `c${i + 1}`;

export function digestPrompt(chats: DigestInput[]): string {
  const body = chats.map((c, i) => [`[chat ${ref(i)}] ${c.group ? 'group' : '1:1 chat'} "${cleanName(c.name) || 'Chat'}"`, transcript(c.messages)].join('\n')).join('\n\n');
  return [
    `Today's messages in ${chats.length} WhatsApp ${chats.length === 1 ? 'chat' : 'chats'}, oldest first in each:`,
    fence('conversation', body),
    fence('request', 'Write the digest of the day: an overview and one item per chat.'),
  ].join('\n\n');
}

/**
 * Lo que devolvió el modelo, con los chats que se mandaron (en ese orden): un ref desconocido o repetido se ignora y a
 * un chat que el modelo salteó le queda el resumen vacío (la pantalla igual lo lista). Con `mask` (quien mira ve los
 * teléfonos ocultos), lo que vuelve tampoco los trae.
 */
export function cleanDigest(out: DigestOutput, chats: DigestInput[], total: number, mask = false): DayDigest {
  const text = (v: unknown, n: number) => {
    const s = String(v ?? '')
      .replace(/[–—]/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, n);
    return mask ? maskPhoneText(s) : s;
  };
  const byRef = new Map<string, DigestOutput['chats'][number]>();
  for (const item of out.chats ?? []) {
    const key = String(item?.ref ?? '')
      .replace(/[^\w]/g, '')
      .toLowerCase();
    if (key && !byRef.has(key)) byRef.set(key, item);
  }
  return {
    overview: text(out.overview, 900),
    chats: chats.map((c, i) => {
      const hit = byRef.get(ref(i));
      return {
        id: c.id,
        name: c.name,
        group: c.group,
        messages: c.messages.length,
        summary: text(hit?.summary, 400),
        pending: text(hit?.pending, 300),
        sentiment: hit && (SENTIMENTS as readonly string[]).includes(hit.sentiment) ? hit.sentiment : 'neutral',
      };
    }),
    total: Math.max(total, chats.length),
  };
}

/**
 * La respuesta del modelo falso de e2e: se arma solo con lo que se mandó (así un test comprueba que no entró nada que
 * quien mira no ve).
 */
export function fakeDigest(chats: DigestInput[]): DigestOutput {
  return {
    overview: `${chats.length} chats today.`,
    chats: chats.map((c, i) => {
      const theirs = c.messages.filter((m) => !m.fromMe);
      const last = theirs[theirs.length - 1] ?? c.messages[c.messages.length - 1];
      const asked = theirs.filter((m) => m.text.includes('?'));
      const angry = theirs.some((m) => /(!{2,}|terrible|enojad|horrible|p[ée]ssim|angry)/i.test(m.text));
      return {
        ref: ref(i),
        summary: `${c.messages.length} messages today. Last: ${last ? last.text.slice(0, 80) : '(none)'}`,
        pending: asked.length ? `Answer: ${asked[asked.length - 1].text.slice(0, 80)}` : '',
        sentiment: angry ? 'negative' : 'neutral',
      };
    }),
  };
}
