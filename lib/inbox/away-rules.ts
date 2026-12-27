/**
 * Inbox, respuesta automática de ausencia (lib/inbox/away.ts): las reglas sin base de datos, para el servidor, la
 * sincronización de Gmail y Outlook, el navegador y los tests.
 */

/** Una vez por persona cada tantos días (Gmail contesta igual: una vez cada 4 días a quien vuelve a escribir). */
export const AWAY_REPEAT_MS = 4 * 86_400_000;
/** El texto de la respuesta, como mucho. */
export const AWAY_TEXT_MAX = 4000;

export interface AwaySettings {
  on: boolean;
  text: string;
  /** ISO: desde cuándo contesta (null = desde que se guarda). */
  from: string | null;
  /** ISO: hasta cuándo (null = hasta apagarla). */
  until: string | null;
}

/** La respuesta automática está contestando ahora: prendida, con texto y dentro de las fechas. */
export function awayActive(s: Pick<AwaySettings, 'on' | 'text' | 'from' | 'until'>, now: Date): boolean {
  if (!s.on || !s.text.trim()) return false;
  const t = now.getTime();
  if (s.from && Date.parse(s.from) > t) return false;
  if (s.until && Date.parse(s.until) <= t) return false;
  return true;
}

function cleanIso(raw: unknown): string | null | undefined {
  if (raw === null || raw === '' || raw === undefined) return null;
  if (typeof raw !== 'string' || raw.length > 40) return undefined;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

/**
 * Lo que manda el navegador, limpio: null si algo no sirve (texto vacío con la respuesta prendida, una fecha que no es
 * fecha, o "hasta" antes de "desde").
 */
export function cleanAwayInput(raw: unknown): AwaySettings | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.on !== 'boolean') return null;
  const text = typeof r.text === 'string' ? r.text.replace(/\r\n/g, '\n').trim() : '';
  if (text.length > AWAY_TEXT_MAX) return null;
  if (r.on && !text) return null;
  const from = cleanIso(r.from);
  const until = cleanIso(r.until);
  if (from === undefined || until === undefined) return null;
  if (from && until && Date.parse(until) <= Date.parse(from)) return null;
  return { on: r.on, text, from, until };
}

/** Direcciones que no leen respuestas: no-reply, rebotes, avisos de sistemas. */
const NO_REPLY = /^(no[-_.]?reply|do[-_.]?not[-_.]?reply|donotreply|mailer[-_.]?daemon|postmaster|bounces?|notifications?|notify|alerts?|automated|auto[-_.]?confirm)([-+_.].*)?$/i;

export function isNoReplyAddress(address: string): boolean {
  const a = address.trim().toLowerCase();
  const at = a.lastIndexOf('@');
  if (at <= 0) return true;
  const local = a.slice(0, at);
  return NO_REPLY.test(local) || local.includes('noreply') || local.includes('no-reply');
}

/**
 * ¿El correo lo mandó una máquina? RFC 3834 (Auto-Submitted distinto de "no"), Precedence bulk/list/junk/auto_reply y
 * los encabezados de respuestas automáticas de Exchange y otros. A esos nunca se les contesta (evita los ida y vuelta
 * entre dos respuestas automáticas).
 */
export function isAutomatedMail(header: (name: string) => string | null | undefined): boolean {
  const auto = (header('auto-submitted') ?? '').trim().toLowerCase();
  if (auto && auto !== 'no') return true;
  const precedence = (header('precedence') ?? '').trim().toLowerCase();
  if (['bulk', 'list', 'junk', 'auto_reply'].includes(precedence)) return true;
  if ((header('x-autoreply') ?? '').trim() || (header('x-autorespond') ?? '').trim()) return true;
  const suppress = (header('x-auto-response-suppress') ?? '').toLowerCase();
  if (/\b(all|oof|autoreply)\b/.test(suppress)) return true;
  return false;
}

/** El meta de un correo recibido dice que lo mandó una máquina (`auto`, lo guarda la sincronización). */
export function autoOfMeta(meta: string | null | undefined): boolean {
  if (!meta) return false;
  try {
    return (JSON.parse(meta) as { auto?: unknown }).auto === true;
  } catch {
    return false;
  }
}

/** Las fechas del formulario (día local, AAAA-MM-DD) a ISO: "desde" a las 00:00 y "hasta" al final del día. */
export function dayStartIso(day: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

export function dayEndIso(day: string): string | null {
  const start = dayStartIso(day);
  if (!start) return null;
  const d = new Date(start);
  d.setDate(d.getDate() + 1);
  return d.toISOString();
}

/** ISO a día local (AAAA-MM-DD) para el campo de fecha. `end`: el "hasta" guardado es el comienzo del día siguiente. */
export function isoToDay(iso: string | null | undefined, end = false): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms - (end ? 1 : 0));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Un día guardado para leer ("20 dic."). `end`: el "hasta" guardado (el comienzo del día siguiente). */
export function awayDayLabel(iso: string, locale: string, end = false): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms - (end ? 1 : 0)).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
}
