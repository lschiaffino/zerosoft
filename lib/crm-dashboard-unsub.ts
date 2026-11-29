/**
 * Baja de un envío programado de un dashboard del CRM (lib/crm-dashboard-schedules.ts) sin sesión: un token
 * firmado (HMAC con el secreto de la sesión, con su propio propósito) con el envío y la persona. Va en el link del
 * pie (abre la confirmación en /[locale]/email/unsubscribe) y en List-Unsubscribe con List-Unsubscribe-Post
 * (RFC 8058: POST de un clic a /api/crm/dashboards/schedules/unsubscribe). Server-only.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

/** Prefijo de estos tokens: no se confunden con los del resumen del día ni los de ciclo de vida. */
const UNSUB_PREFIX = 'cd1';

/** El secreto de la sesión. En producción sin secreto no hay token (y el email sale sin link de baja de un clic). */
function unsubSecret(): string | null {
  const s = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET || '';
  if (s) return s;
  return process.env.NODE_ENV === 'production' ? null : 'zerosoft-dev-crm-dashboard-unsub';
}

function unsubSign(key: string, scheduleId: string, personId: string): string {
  return createHmac('sha256', key).update(`crm-dashboard-unsub|${scheduleId}|${personId}`).digest('base64url').slice(0, 32);
}

/** Token de baja de una persona de un envío: cd1.<envío>.<persona>.<firma> (ids en base64url). null si no hay secreto. */
export function scheduleUnsubscribeToken(scheduleId: string, personId: string): string | null {
  const key = unsubSecret();
  if (!key || !scheduleId || !personId) return null;
  const b = (x: string) => Buffer.from(x).toString('base64url');
  return `${UNSUB_PREFIX}.${b(scheduleId)}.${b(personId)}.${unsubSign(key, scheduleId, personId)}`;
}

/** El envío y la persona del token, o null si no es de esta baja, está incompleto o la firma no coincide. */
export function parseScheduleUnsubscribeToken(token: unknown): { scheduleId: string; personId: string } | null {
  if (typeof token !== 'string' || token.length > 600) return null;
  const key = unsubSecret();
  if (!key) return null;
  const [prefix, a, b, sig, ...rest] = token.split('.');
  if (prefix !== UNSUB_PREFIX || !a || !b || !sig || rest.length) return null;
  const scheduleId = Buffer.from(a, 'base64url').toString('utf8');
  const personId = Buffer.from(b, 'base64url').toString('utf8');
  const bad = (x: string) => !x || x.length > 200 || /[\p{Cc}|]/u.test(x);
  if (bad(scheduleId) || bad(personId)) return null;
  const expected = Buffer.from(unsubSign(key, scheduleId, personId));
  const got = Buffer.from(sig);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  return { scheduleId, personId };
}

/** Los links de baja: la página (pie del email) y el POST de un clic (List-Unsubscribe). */
export function scheduleUnsubscribeLinks(scheduleId: string, personId: string, locale: string, origin: string): { pageUrl: string; oneClickUrl: string } | null {
  const token = scheduleUnsubscribeToken(scheduleId, personId);
  if (!token) return null;
  const t = encodeURIComponent(token);
  return { pageUrl: `${origin}/${locale}/email/unsubscribe?t=${t}`, oneClickUrl: `${origin}/api/crm/dashboards/schedules/unsubscribe?t=${t}` };
}

/** Encabezados de baja de un clic (RFC 8058); en producción solo con https. */
export function scheduleUnsubscribeHeaders(links: { oneClickUrl: string } | null): Record<string, string> {
  if (!links || (process.env.NODE_ENV === 'production' && !links.oneClickUrl.startsWith('https://'))) return {};
  return { 'List-Unsubscribe': `<${links.oneClickUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
}
