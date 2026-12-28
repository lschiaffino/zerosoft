/**
 * Las reglas de "Llegar a cero" sin base de datos (las usa también el cliente): los cortes, las vistas donde está y
 * qué chat entra. La acción está en lib/inbox/zero.ts.
 */
import type { InboxView, ThreadDto } from './types';

export const ZERO_AGES = ['day', 'week', 'month', 'all'] as const;
export type ZeroAge = (typeof ZERO_AGES)[number];

/** Cuántos chats como mucho por vez (el mismo tope que la acción sobre varios: deshacer los devuelve en un pedido). */
export const ZERO_MAX = 500;

/** Las vistas de la bandeja donde tiene sentido: las de chats pendientes (no Hechos, Archivados, Pospuestos...). */
export const ZERO_VIEWS: ReadonlySet<InboxView> = new Set<InboxView>(['inbox', 'unread', 'reply', 'waiting', 'whatsapp', 'email', 'groups', 'favorites', 'vip', 'calendar', 'newsletters', 'internal', 'nofolder']);

export function isZeroAge(v: unknown): v is ZeroAge {
  return typeof v === 'string' && (ZERO_AGES as readonly string[]).includes(v);
}

/** El corte: lo que tuvo actividad antes de esto entra. Con 'all', todo (null). Un mes son 30 días. */
export function zeroCutoff(age: ZeroAge, now: Date): Date | null {
  const day = 86_400_000;
  if (age === 'all') return null;
  return new Date(now.getTime() - (age === 'day' ? 1 : age === 'week' ? 7 : 30) * day);
}

/** Si un chat de la lista entra: no fijado y con su última actividad antes del corte. */
export function zeroPicks(thread: Pick<ThreadDto, 'pinned' | 'lastMessageAt'>, cutoff: Date | null): boolean {
  if (thread.pinned) return false;
  if (!cutoff) return true;
  const at = thread.lastMessageAt ? Date.parse(thread.lastMessageAt) : NaN;
  // Sin fecha (un chat vacío): es viejo.
  return !Number.isFinite(at) || at < cutoff.getTime();
}

