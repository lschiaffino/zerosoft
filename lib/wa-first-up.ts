/**
 * "Lo primero" (como el Home de Superhuman Mail): de los chats que esperan tu respuesta, los tres que más te
 * necesitan. Lo usan Inbox (la vista Por responder) y Lines (los chats sin responder tuyos o sin asignar), en el
 * panel de la derecha cuando no hay un chat abierto.
 *
 * El puntaje es en horas, para que se pueda explicar: lo que esperó (hasta tres días), más un día por VIP, medio
 * día si el último mensaje pregunta algo y un día si el chat es tuyo (asignado a vos). Así una pregunta de un VIP de
 * hace una hora pasa adelante de un "gracias" de ayer, pero no de un chat que espera desde hace tres días.
 */

export interface FirstUpCandidate {
  id: string;
  /** Desde cuándo espera respuesta (ISO). Sin fecha, cuenta como recién llegado. */
  waitingSince: string | null;
  vip?: boolean;
  /** El último mensaje (vista previa). */
  preview?: string;
  /** Asignado a quien mira (Lines). */
  mine?: boolean;
}

export type FirstUpReason = 'vip' | 'question' | 'mine';

export const FIRST_UP_MAX = 3;
const CAP_HOURS = 72;
const BONUS: Record<FirstUpReason, number> = { vip: 24, question: 12, mine: 24 };

/** ¿El texto pregunta algo? Un signo de pregunta (también el de apertura) en cualquier parte. */
export function asksQuestion(text: string | null | undefined): boolean {
  return /[?¿？]/.test(text ?? '');
}

/** Por qué un chat sube: VIP, pregunta, tuyo (en ese orden, para las marcas de la fila). */
export function firstUpReasons(c: FirstUpCandidate): FirstUpReason[] {
  const out: FirstUpReason[] = [];
  if (c.vip) out.push('vip');
  if (asksQuestion(c.preview)) out.push('question');
  if (c.mine) out.push('mine');
  return out;
}

/** Horas de espera sin tope (fechas de SQLite "AAAA-MM-DD HH:MM:SS" se leen como UTC). */
function rawHours(since: string | null, now: number): number {
  if (!since) return 0;
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(since) ? since : `${since.replace(' ', 'T')}Z`);
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, (now - t) / 3_600_000);
}

export function firstUpScore(c: FirstUpCandidate, now: number = Date.now()): number {
  return Math.min(rawHours(c.waitingSince, now), CAP_HOURS) + firstUpReasons(c).reduce((s, r) => s + BONUS[r], 0);
}

/**
 * Los candidatos ordenados de más a menos urgente (todos: la tarjeta muestra los primeros FIRST_UP_MAX y, al marcar
 * uno como hecho, sube el siguiente). Empate: el que espera hace más, después el id (orden estable).
 */
export function rankFirstUp<T extends FirstUpCandidate>(items: readonly T[], now: number = Date.now()): T[] {
  const seen = new Set<string>();
  const scored = items
    .filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)))
    .map((c) => ({ c, s: firstUpScore(c, now), w: rawHours(c.waitingSince, now) }));
  scored.sort((a, b) => b.s - a.s || b.w - a.w || (a.c.id < b.c.id ? -1 : a.c.id > b.c.id ? 1 : 0));
  return scored.map((x) => x.c);
}
