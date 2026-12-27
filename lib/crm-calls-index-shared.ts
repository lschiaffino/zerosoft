/**
 * CRM, página de Llamadas (el índice de llamadas de HubSpot): las llamadas
 * registradas del equipo en una lista con filtros por fecha, responsable,
 * resultado, dirección, canal y texto. Puro: el estado del listado como lo
 * guarda la URL y los rangos de días en la zona de quien mira. Lo usan el
 * server, el componente y los unitarios.
 *
 * Una llamada es una actividad `type = 'call'`; pasó en `due_at` (las
 * registradas sin fecha, en `created_at`) y dura `duration_min`. El canal va en
 * `channel`: '' = teléfono, 'browser' = desde el navegador, y los toques que
 * HubSpot también deja registrar a mano (WhatsApp, SMS, LinkedIn, correo postal).
 */
import { CALL_CHANNELS } from './crm-calls';
import { daysRangeUtc, localDay, rangeBoundsUtc } from './crm-meetings-shared';

/** Pestañas de fechas: todas (por defecto, como "All calls"), hoy, esta semana y este mes. */
export const CALL_RANGES = ['all', 'today', 'week', 'month'] as const;
export type CallRange = (typeof CALL_RANGES)[number];

export const CALL_DIRECTIONS = ['inbound', 'outbound'] as const;
export type CallDirection = (typeof CALL_DIRECTIONS)[number];

/**
 * Canal del filtro: 'phone' (por defecto: las de teléfono y las del navegador,
 * lo que HubSpot llama llamadas), uno de los toques o 'any' (todos).
 */
export const CALL_CHANNEL_FILTERS = ['phone', 'whatsapp', 'sms', 'linkedin', 'postal', 'any'] as const;
export type CallChannelFilter = (typeof CALL_CHANNEL_FILTERS)[number];

export const CALL_SORTS = ['-start', 'start', 'subject', '-subject', '-duration', 'duration'] as const;
export type CallSort = (typeof CALL_SORTS)[number];

export const CALL_PAGE_SIZE = 50;

export interface CallFilter {
  range: CallRange;
  /** Persona, 'me' (quien mira) o 'unassigned'. */
  owner?: string;
  /** Un resultado (clave de los de siempre o texto configurado) o 'none' (sin resultado). */
  outcome?: string;
  direction?: CallDirection;
  channel: CallChannelFilter;
  q?: string;
  sort: CallSort;
}

function pick<T extends string>(list: readonly T[], v: unknown): T | undefined {
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : undefined;
}

function idParam(v: unknown): string | undefined {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : undefined;
}

/** Filtro desde la URL. Lo que no se entiende se ignora. */
export function parseCallFilter(state: Record<string, string | string[] | undefined>): CallFilter {
  const one = (k: string): string | undefined => {
    const v = state[k];
    return typeof v === 'string' ? v : undefined;
  };
  const q = (one('q') ?? '').trim().slice(0, 200);
  const owner = one('owner');
  // Los resultados configurados son texto libre (hasta 60 caracteres, lib/crm-calls.ts).
  const outcome = (one('outcome') ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return {
    range: pick(CALL_RANGES, one('range')) ?? 'all',
    owner: owner === 'me' || owner === 'unassigned' ? owner : idParam(owner),
    outcome: outcome || undefined,
    direction: pick(CALL_DIRECTIONS, one('direction')),
    channel: pick(CALL_CHANNEL_FILTERS, one('channel')) ?? 'phone',
    q: q || undefined,
    sort: pick(CALL_SORTS, one('sort')) ?? '-start',
  };
}

/** Params de la URL que reproducen el filtro (sin los valores por defecto), con los cambios de `extra`. */
export function callQuery(f: CallFilter, extra: Partial<Record<string, string | undefined>> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  if (f.range !== 'all') out.range = f.range;
  if (f.owner) out.owner = f.owner;
  if (f.outcome) out.outcome = f.outcome;
  if (f.direction) out.direction = f.direction;
  if (f.channel !== 'phone') out.channel = f.channel;
  if (f.q) out.q = f.q;
  if (f.sort !== '-start') out.sort = f.sort;
  for (const [k, v] of Object.entries(extra)) {
    if (v === undefined || v === '') delete out[k];
    else out[k] = v;
  }
  return out;
}

/** Valores de `crm_activities.channel` que entran con cada filtro de canal (null = todos). */
export function channelValues(channel: CallChannelFilter): string[] | null {
  if (channel === 'any') return null;
  if (channel === 'phone') return ['', 'browser'];
  return (CALL_CHANNELS as readonly string[]).includes(channel) ? [channel] : ['', 'browser'];
}

/** Límites de cada pestaña en UTC ('YYYY-MM-DD HH:MM:SS', cerrados), con los días de `tz`. */
export function callRangeBoundsUtc(range: CallRange, tz: string, now: Date): { start?: string; end?: string } {
  if (range === 'today' || range === 'week') return rangeBoundsUtc(range, tz, now);
  if (range === 'month') {
    const first = `${localDay(tz, now).slice(0, 7)}-01`;
    const [y, m] = first.split('-').map(Number);
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return daysRangeUtc(first, days, tz);
  }
  return {};
}
