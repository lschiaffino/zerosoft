import type { ProviderKind } from './groups-provider';
import { parseDbUtc } from './utils';

/**
 * Calentamiento de un número recién vinculado. WhatsApp mira con más cuidado a
 * un número joven que manda mucho de golpe: durante las primeras dos semanas
 * sugerimos un tope de mensajes masivos por día que sube con la edad de la
 * línea. Es una sugerencia (aviso en Números y en el envío masivo), no un
 * límite: nunca frena un envío.
 */
export const WARMUP_DAYS = 14;

/** Tope sugerido por día según los días desde que se vinculó la línea (el día 0 es el de la vinculación). */
const STEPS: Array<{ untilDay: number; perDay: number }> = [
  { untilDay: 3, perDay: 20 },
  { untilDay: 7, perDay: 50 },
  { untilDay: WARMUP_DAYS, perDay: 100 },
];

/**
 * Solo las líneas por QR (WhatsApp personal o Business vinculado). La API
 * oficial tiene sus propios niveles de Meta y la línea de ejemplo no manda
 * nada; la falsa (demo y e2e) se comporta como una por QR.
 */
const WARMUP_PROVIDERS: ProviderKind[] = ['managed', 'evolution', 'waha', 'fake'];

export interface Warmup {
  /** Días enteros desde que se vinculó (0 = hoy). */
  ageDays: number;
  /** Mensajes masivos sugeridos por día a esta edad. */
  perDay: number;
  /** Cuándo termina el calentamiento (ISO). */
  endsAt: string;
}

/** Calentamiento de la línea, o null si ya pasó (o si no aplica a su tipo de conexión). */
export function lineWarmup(line: { provider: ProviderKind; createdAt: string }, now: Date = new Date()): Warmup | null {
  if (!WARMUP_PROVIDERS.includes(line.provider) || !line.createdAt) return null;
  const linked = parseDbUtc(line.createdAt);
  if (Number.isNaN(linked.getTime())) return null;
  const ageDays = Math.max(0, Math.floor((now.getTime() - linked.getTime()) / 86_400_000));
  const step = STEPS.find((s) => ageDays < s.untilDay);
  if (!step) return null;
  return { ageDays, perDay: step.perDay, endsAt: new Date(linked.getTime() + WARMUP_DAYS * 86_400_000).toISOString() };
}

/** El envío pasa el tope sugerido para la edad de la línea: devuelve el calentamiento para el aviso. */
export function warmupOverLimit(line: { provider: ProviderKind; createdAt: string } | undefined, recipients: number, now: Date = new Date()): Warmup | null {
  if (!line) return null;
  const w = lineWarmup(line, now);
  return w && recipients > w.perDay ? w : null;
}
