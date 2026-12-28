import type { Question } from './types';

/** Tope del campo de texto: el máximo de la pregunta, recortado al límite duro del motor. */
export function textLimit(q: Pick<Question, 'type' | 'max'>): number | null {
  if (q.type !== 'short_text' && q.type !== 'long_text') return null;
  if (q.max === undefined || !Number.isFinite(q.max) || q.max < 1) return null;
  return Math.min(Math.floor(q.max), q.type === 'short_text' ? 1000 : 10000);
}

/**
 * Estado del contador de caracteres. `near` marca los últimos caracteres
 * (10 o el 10% del tope, lo que sea mayor): ahí se resalta y se anuncia a
 * lectores de pantalla, para no leer un número en cada tecla.
 */
export function textCounter(length: number, limit: number): { remaining: number; near: boolean } {
  const remaining = Math.max(0, limit - length);
  return { remaining, near: remaining <= Math.max(10, Math.ceil(limit * 0.1)) };
}
