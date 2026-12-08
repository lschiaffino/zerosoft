/**
 * Inbox: confirmación de lectura en los correos que se mandan (como Superhuman o Spark). Opcional por cuenta de Gmail
 * (Ajustes › Cuentas › Gmail, apagado por defecto). Con la opción prendida, cada correo que sale de Inbox (nuevo,
 * respuesta o programado) lleva una imagen de 1×1 servida por /api/inbox/o/<token>.gif. Cuando el cliente de correo de
 * quien lo recibe la carga, se guarda la primera vez, la última y cuántas veces.
 *
 * Privacidad: el token es al azar (24 bytes) y es lo único que viaja; la URL no dice de qué persona, workspace ni
 * correo es. La ruta siempre responde el mismo GIF (exista o no el token) y nunca guarda la IP ni el navegador de
 * quien abre.
 *
 * Lo que no cuenta: bots y scanners, la precarga en los primeros segundos y la primera de un proxy de imágenes de
 * webmail en los primeros minutos (la heurística de CRM, classifyTrackingHit), la misma apertura repetida dentro de un
 * minuto, y quien lo mandó cuando abre desde la misma IP desde la que lo mandó. Falsos positivos conocidos: Apple Mail
 * con "Proteger la actividad de Mail" baja las imágenes al recibir el correo (se ve como abierto aunque no se lea), y el
 * proxy de imágenes de Gmail oculta la IP (quien lo mandó y lo mira en "Enviados" de Gmail pasados unos minutos cuenta).
 * Con las imágenes bloqueadas, no se ve la apertura. Server-only.
 */
import { randomBytes } from 'crypto';
import { getDb } from '../db';

/** El token del pixel: 24 bytes al azar en base64url (32 caracteres). */
export function newOpenToken(): string {
  return randomBytes(24).toString('base64url');
}

export function isOpenToken(v: string): boolean {
  return /^[A-Za-z0-9_-]{32}$/.test(v);
}

function appBase(): string {
  return (process.env.NEXTAUTH_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}

export function openPixelUrl(token: string, base = appBase()): string {
  return `${base}/api/inbox/o/${token}.gif`;
}

/** Un pixel nuestro en el HTML de un correo (también citado en una respuesta de otra persona). */
export const OWN_PIXEL_RE = /\/api\/inbox\/o\/[A-Za-z0-9_-]{32}\.gif/;

/** El HTML del correo con el pixel al final. */
export function withOpenPixel(html: string, token: string, base = appBase()): string {
  return `${html}<img src="${openPixelUrl(token, base)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">`;
}

/** El hash de la IP del pedido que manda el correo ('' fuera de un pedido, como en el cron de los programados). */
export async function senderIpHash(): Promise<string> {
  try {
    const { headers } = await import('next/headers');
    const h = await headers();
    const { clientIp, hashedIp } = await import('../rate-limit');
    const ip = clientIp({ headers: h } as unknown as Request);
    return ip && ip !== 'unknown' ? hashedIp(ip) : '';
  } catch {
    return '';
  }
}

/** Guarda el token de un correo que acaba de salir con pixel. */
export async function rememberOpenToken(input: { owner: string; messageId: string; token: string; sentAt: string; senderIp: string }): Promise<void> {
  await getDb()
    .prepare('INSERT INTO inbox_email_opens (token, message_id, owner_id, sent_at, sender_ip) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
    .run(input.token, input.messageId, input.owner, input.sentAt, input.senderIp);
}

export type OpenDecision = 'count' | 'bot' | 'prefetch' | 'duplicate' | 'self' | 'unknown';

interface OpenRow {
  token: string;
  message_id: string;
  owner_id: string;
  sent_at: string;
  sender_ip: string;
  open_count: number;
  last_open_at: string | null;
}

const date = (s: string | null | undefined): Date | null => {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Una carga del pixel. `ipHash`: el hash de la IP de quien lo carga ('' si no se sabe). Solo suma si la heurística la
 * cuenta y no es quien lo mandó; nunca guarda la IP ni el navegador.
 */
export async function recordOpen(token: string, opts: { userAgent: string; ipHash: string; now?: Date }): Promise<OpenDecision> {
  if (!isOpenToken(token)) return 'unknown';
  const db = getDb();
  const row = (await db.prepare('SELECT token, message_id, owner_id, sent_at, sender_ip, open_count, last_open_at FROM inbox_email_opens WHERE token = ?').get(token)) as OpenRow | undefined;
  if (!row) return 'unknown';
  if (opts.ipHash && row.sender_ip && opts.ipHash === row.sender_ip) return 'self';
  const now = opts.now ?? new Date();
  const { classifyTrackingHit } = await import('../crm-email');
  const decision = classifyTrackingHit({
    kind: 'open',
    userAgent: opts.userAgent,
    sentAt: date(row.sent_at),
    now,
    lastSameAt: date(row.last_open_at),
    priorCounted: Number(row.open_count) || 0,
  });
  if (decision !== 'count') return decision;
  const ts = now.toISOString();
  // La primera apertura se toma con compare-and-set: si dos llegan a la vez, una sola avisa.
  const first = await db.prepare('UPDATE inbox_email_opens SET first_open_at = ? WHERE token = ? AND first_open_at IS NULL').run(ts, token);
  await db.prepare('UPDATE inbox_email_opens SET open_count = open_count + 1, last_open_at = ? WHERE token = ?').run(ts, token);
  if (first.changes > 0) await notifyFirstOpen(row.owner_id, row.message_id).catch(() => null);
  return 'count';
}

/**
 * Avisa a quien mandó el correo la primera vez que se abre (la campana, con el link al hilo), como el aviso de CRM
 * "abrió el correo". Las aperturas siguientes no avisan: se ven en el hilo.
 */
async function notifyFirstOpen(owner: string, messageId: string): Promise<void> {
  const m = (await getDb()
    .prepare('SELECT m.thread_id, m.subject, m.email_to, t.title FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE m.id = ? AND m.owner_id = ?')
    .get(messageId, owner)) as { thread_id: string; subject: string; email_to: string; title: string } | undefined;
  if (!m) return;
  const [{ createNotification }, { localized }] = await Promise.all([import('../notifications'), import('../notification-copy')]);
  const to = String(m.email_to ?? '').split(',')[0].trim();
  const subject = (m.subject || m.title || '').trim().slice(0, 160) || '(no subject)';
  await createNotification({
    userId: owner,
    type: 'email_activity',
    title: localized('emailOpened', { to, subject }),
    href: `/app/inbox?t=${encodeURIComponent(m.thread_id)}`,
    sourceType: 'inbox_email',
    sourceId: messageId,
  });
}

export interface ReadReceipt {
  opens: number;
  firstOpenAt: string | null;
  lastOpenAt: string | null;
}

/** De estos mensajes (de la persona), los que salieron con pixel y lo que se sabe de ellos. */
export async function receiptsFor(owner: string, ids: string[]): Promise<Map<string, ReadReceipt>> {
  const out = new Map<string, ReadReceipt>();
  if (!ids.length) return out;
  const rows = (await getDb()
    .prepare(`SELECT message_id, open_count, first_open_at, last_open_at FROM inbox_email_opens WHERE owner_id = ? AND message_id IN (${ids.map(() => '?').join(',')})`)
    .all(owner, ...ids)) as Array<{ message_id: string; open_count: number; first_open_at: string | null; last_open_at: string | null }>;
  for (const r of rows) out.set(r.message_id, { opens: Number(r.open_count) || 0, firstOpenAt: r.first_open_at, lastOpenAt: r.last_open_at });
  return out;
}
