import { createHash } from 'crypto';
import { appendFileSync } from 'fs';
import type { OutboundTag } from './outbound-guard';

/**
 * Email — envío simple de confirmaciones. Sin dependencias externas.
 * - Resend: si existe RESEND_API_KEY se envía vía fetch.
 * - Sin RESEND_API_KEY: loguea en consola (desarrollo/demo).
 * Si Resend está configurado y falla (o no contesta en EMAIL_TIMEOUT_MS), devuelve ok:false con el motivo
 * (code) y si conviene reintentar (retryable). Nunca tira una excepción.
 *
 * Templates: mínimos, blanco/negro, monospace (marca zerosoft). El brand_color
 * del event type solo aparece como acento pequeño.
 */

export interface EmailAttachment {
  filename: string;
  /** Texto (utf8) o, con encoding 'base64', bytes ya en base64 (un PDF). */
  content: string;
  contentType?: string;
  encoding?: 'utf8' | 'base64';
  /** Imagen dentro del HTML (src="cid:…"): Resend la manda en línea con este Content-ID. */
  contentId?: string;
}

interface SendOptions {
  /** Una dirección, o varias separadas por coma (CRM: un 1:1 a más de una persona). */
  to: string;
  /** Con copia y con copia oculta (CRM: email 1:1 desde una ficha). */
  cc?: string[];
  bcc?: string[];
  subject: string;
  text: string;
  html?: string;
  attachments?: EmailAttachment[];
  /** Remitente; por defecto el de EMAIL_FROM (o el de Calendar). Los avisos de apps usan appSender(). */
  from?: string;
  /** Reply-To (Chat: la dirección de entrada de la conversación, lib/chat-email.ts). */
  replyTo?: string;
  /** Headers extra (Chat: In-Reply-To y References para agrupar el hilo). */
  headers?: Record<string, string>;
  /** Resend no manda dos veces con la misma clave (24 h): para reintentos tras una respuesta perdida. */
  idempotencyKey?: string;
  /** Cuánto se espera a Resend antes de cortar (por defecto 10 s; 20 s con adjuntos). */
  timeoutMs?: number;
  /**
   * Email que sale a nombre de un workspace hacia alguien que puede ser de afuera (Sign, Send...): pasa por los
   * límites de lib/outbound-guard.ts (workspace suspendido o en pausa, tope del día, volumen raro). Sin esto, no.
   */
  outbound?: OutboundTag;
}

/**
 * Por qué no salió un email (con Resend):
 * - timeout: Resend no contestó a tiempo y se cortó. Puede haber salido igual: un reintento con la misma
 *   idempotencyKey y el mismo contenido no lo repite.
 * - network: no se pudo hablar con Resend.
 * - rate_limited: 429 (por segundo, o la cuota del día o del mes).
 * - idempotency_in_progress: 409, otro envío con la misma clave se está procesando; se puede reintentar después.
 * - idempotency_conflict: 409, la clave ya se usó en las últimas 24 h con otro contenido. Resend no dice si aquel
 *   salió: no sirve reintentar con esa clave; quien la armó decide (otra clave, o darlo por mandado).
 * - rejected: Resend lo rechazó (datos, dominio, clave de API): reintentar igual no sirve.
 * - provider: error de Resend (5xx); se puede reintentar.
 * - blocked: no se mandó por los límites de abuso (lib/outbound-guard.ts); `error` dice cuál (outbound_suspended,
 *   outbound_paused, outbound_cap). Reintentar igual no sirve.
 */
export type EmailErrorCode = 'timeout' | 'network' | 'rate_limited' | 'idempotency_in_progress' | 'idempotency_conflict' | 'rejected' | 'provider' | 'blocked';

export interface SendEmailResult {
  ok: boolean;
  provider?: string;
  id?: string;
  error?: string;
  status?: number;
  retryAfter?: number;
  /** Solo si no salió. */
  code?: EmailErrorCode;
  /** Solo si no salió: si tiene sentido reintentar el mismo envío (misma clave y contenido) más tarde. */
  retryable?: boolean;
}

/** Por defecto, cuánto se espera a Resend (un envío colgado no traba un login ni un cron). */
export const EMAIL_TIMEOUT_MS = 10_000;

function resendErrorCode(status: number, name: string | undefined): EmailErrorCode {
  // Solo un 409 que dice que la clave se usó con otro contenido es un conflicto; uno que no se pudo leer se trata
  // como "en curso" (se reintenta), para no dar por mandado algo que no se sabe.
  if (status === 409) return name === 'invalid_idempotent_request' ? 'idempotency_conflict' : 'idempotency_in_progress';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'provider';
  return 'rejected';
}

function retryableCode(code: EmailErrorCode): boolean {
  return code !== 'idempotency_conflict' && code !== 'rejected' && code !== 'blocked';
}

/**
 * Para un envío cuya idempotencyKey identifica un email que sale una sola vez (la confirmación de un pedido, una
 * campaña a una persona): ¿ya lo tiene Resend? Sí si salió, o si esa clave ya se usó en las últimas 24 h con otro
 * contenido (409): un intento anterior de ese mismo email llegó a Resend (por ejemplo, uno que se cortó por tiempo y
 * salió igual) y mandarlo de nuevo lo repetiría. Resend no documenta si guarda la clave de un intento que falló:
 * para emails que se arman de nuevo en cada intento y donde uno repetido molesta poco (resúmenes), mejor una clave
 * que incluya el contenido (emailContentKey), así un reintento con otro contenido sale.
 */
export function emailAccepted(res: SendEmailResult): boolean {
  return res.ok || res.code === 'idempotency_conflict';
}

/**
 * Una idempotencyKey corta (hasta 256 caracteres en Resend) para `parts` y el contenido del email: el mismo email
 * reintentado lleva la misma clave (Resend no lo repite); uno que cambió entre intentos lleva otra.
 */
export function emailContentKey(prefix: string, parts: string[], mail: { from?: string; to: string; subject: string; text: string; html?: string }): string {
  const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('base64url').slice(0, 22);
  // El remitente entra en la clave (el mismo que usa sendEmail si no se pasa): si cambia, es otro email y Resend no lo
  // confunde con el anterior (un 409 por la misma clave con otro contenido no cuenta como entregado).
  return `${prefix}/${hash(parts)}/${hash([mail.from ?? fromEmail(), mail.to, mail.subject, mail.text, mail.html ?? ''])}`;
}

function fromEmail(): string {
  return process.env.EMAIL_FROM ?? 'calendar@zerosoft.ai';
}

/**
 * Remitente de Chat: "<nombre del widget> vía zerosoft" con la dirección de la
 * app. El "vía" deja claro que no es el dominio del cliente (el nombre lo
 * pone el workspace) y el nombre se limpia y se acorta.
 */
/** Un nombre escrito por una persona, listo para un remitente o un asunto: sin comillas, <>, @ ni saltos, hasta 60. */
export function cleanDisplayName(name: string): string {
  return name.replace(/["\\<>@\r\n]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

export function namedSender(name: string, via = 'via'): string {
  const base = appSender();
  const address = base.match(/<([^>]+)>/)?.[1] ?? base.trim();
  const clean = cleanDisplayName(name);
  return clean ? `"${clean} ${via} zerosoft" <${address}>` : base;
}

/**
 * Remitente general de la app para avisos que no son de Calendar (SLA y
 * recordatorios de Groups, etc.): EMAIL_FROM, salvo que sea la casilla de
 * Calendar; si no, notifications@ del dominio.
 */
export function appSender(): string {
  const env = process.env.EMAIL_FROM?.trim();
  if (env && !/(^|<)\s*calendar@/i.test(env)) return env;
  // El dominio verificado en Resend (p. ej. mail.zerosoft.ai), si está configurado.
  const domain = process.env.RESEND_EMAIL_DOMAIN?.trim().replace(/^@/, '').toLowerCase();
  if (domain && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) return `zerosoft <notifications@${domain}>`;
  return 'zerosoft <notifications@zerosoft.ai>';
}

async function sendResend(opts: SendOptions): Promise<{ id?: string; ok: boolean; error?: string; status?: number; retryAfter?: number; code?: EmailErrorCode }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false };

  // Un Resend que no contesta no traba a quien manda: se corta a los N segundos (también si se cuelga leyendo la
  // respuesta) y vuelve como error, para que se pueda reintentar.
  const controller = new AbortController();
  const ms = opts.timeoutMs ?? (opts.attachments?.length ? 2 * EMAIL_TIMEOUT_MS : EMAIL_TIMEOUT_MS);
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
        ...(opts.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: opts.from ?? fromEmail(),
        to: opts.to.includes(',') ? opts.to.split(',').map((a) => a.trim()).filter(Boolean) : opts.to,
        ...(opts.cc?.length ? { cc: opts.cc } : {}),
        ...(opts.bcc?.length ? { bcc: opts.bcc } : {}),
        subject: opts.subject,
        text: opts.text,
        html: opts.html,
        ...(opts.replyTo ? { reply_to: opts.replyTo } : {}),
        ...(opts.headers && Object.keys(opts.headers).length ? { headers: opts.headers } : {}),
        attachments: opts.attachments?.map((a) => ({
          filename: a.filename,
          content: a.encoding === 'base64' ? a.content : Buffer.from(a.content, 'utf8').toString('base64'),
          content_type: a.contentType,
          ...(a.contentId ? { content_id: a.contentId } : {}),
        })),
      }),
    });
    // Aceptado (2xx): salió, aunque la respuesta no se pueda leer entera.
    const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (!res.ok) {
      return {
        ok: false,
        error: data.message ?? `resend_${res.status}`,
        status: res.status,
        retryAfter: Number(res.headers.get('retry-after')) || undefined,
        code: resendErrorCode(res.status, data.name),
      };
    }
    return { ok: true, id: data.id };
  } catch (err) {
    if (controller.signal.aborted) return { ok: false, error: 'resend_timeout', code: 'timeout' };
    return { ok: false, error: err instanceof Error ? err.message : 'resend_error', code: 'network' };
  } finally {
    clearTimeout(timer);
  }
}

/** Para logs: solo el dominio de cada destinatario. */
function maskAddress(to: string | string[]): string {
  return (Array.isArray(to) ? to : [to]).map((a) => `***@${String(a).split('@')[1] ?? ''}`).join(',');
}

function sendMock(opts: SendOptions): { ok: true; provider: string } {
  const provider = 'console';
  captureEmail(opts);
  // En un deploy sin proveedor de email, el cuerpo (códigos de acceso, links mágicos) y la
  // dirección no van a los logs: solo que no se mandó.
  if (process.env.VERCEL || (process.env.NODE_ENV === 'production' && !process.env.CI && !process.env.EMAIL_CAPTURE_FILE)) {
    // eslint-disable-next-line no-console
    console.warn('[email:console] no email provider configured (RESEND_API_KEY): email not sent');
    return { ok: true, provider };
  }
  // eslint-disable-next-line no-console
  console.log(`[email:${provider}] to=${opts.to} from=${opts.from ?? fromEmail()} subject="${opts.subject}"`);
  // eslint-disable-next-line no-console
  console.log(opts.text);
  if (opts.attachments?.length) {
    // eslint-disable-next-line no-console
    console.log(`[email:${provider}] attachments: ${opts.attachments.map((a) => a.filename).join(', ')}`);
  }
  return { ok: true, provider };
}

/**
 * Solo sin Resend (desarrollo y e2e): con EMAIL_CAPTURE_FILE, cada email que
 * se "manda" se agrega como una línea JSON a ese archivo, para que un test lea
 * el código o el link que recibió una persona. Nunca corre en Vercel.
 */
function captureEmail(opts: SendOptions): void {
  const file = process.env.EMAIL_CAPTURE_FILE;
  if (!file || process.env.VERCEL) return;
  try {
    const line = {
      to: opts.to,
      ...(opts.cc?.length ? { cc: opts.cc } : {}),
      ...(opts.bcc?.length ? { bcc: opts.bcc } : {}),
      from: opts.from ?? fromEmail(),
      replyTo: opts.replyTo ?? null,
      subject: opts.subject,
      text: opts.text,
      attachments: (opts.attachments ?? []).filter((a) => !a.contentId).map((a) => a.filename),
      ...(opts.attachments?.some((a) => a.contentId) ? { inline: opts.attachments.filter((a) => a.contentId).map((a) => a.contentId), html: opts.html ?? '' } : {}),
      at: new Date().toISOString(),
    };
    appendFileSync(file, `${JSON.stringify(line)}\n`);
  } catch {
    /* best effort */
  }
}

export async function sendEmail(opts: SendOptions): Promise<SendEmailResult> {
  // A nombre de un workspace: los límites de abuso antes de salir (lib/outbound-guard.ts).
  let reservation: string | null = null;
  if (opts.outbound) {
    const guard = await import('./outbound-guard');
    const verdict = await guard.reserveOutbound(opts.outbound, opts.to);
    if (!verdict.ok) {
      // eslint-disable-next-line no-console
      console.warn(`[email:guard] not sent source=${opts.outbound.source} reason=${verdict.reason}`);
      return { ok: false, provider: 'guard', error: `outbound_${verdict.reason}`, code: 'blocked', retryable: false };
    }
    reservation = verdict.id;
  }
  const res = await deliverNow(opts);
  if (opts.outbound && reservation) {
    const guard = await import('./outbound-guard');
    if (!res.ok) await guard.releaseOutbound(reservation);
    else await guard.checkUnusualVolume(opts.outbound).catch(() => false);
  }
  return res;
}

async function deliverNow(opts: SendOptions): Promise<SendEmailResult> {
  if (process.env.RESEND_API_KEY) {
    const resend = await sendResend(opts);
    if (resend.ok) return { ok: true, provider: 'resend', id: resend.id };
    const code = resend.code ?? 'provider';
    // eslint-disable-next-line no-console
    console.error(`[email:resend] failed to=${maskAddress(opts.to)} code=${code} error=${resend.error ?? 'unknown'}`);
    return { ok: false, provider: 'resend', error: resend.error ?? 'resend_error', status: resend.status, retryAfter: resend.retryAfter, code, retryable: retryableCode(code) };
  }

  const mock = sendMock(opts);
  return { ok: true, provider: mock.provider };
}

// ---------- Templates ----------

const MONO_STACK = "'SFMono-Regular', Menlo, Consolas, 'Liberation Mono', monospace";

function safeHex(color: string | null | undefined): string | null {
  return color && /^#[0-9A-Fa-f]{6}$/.test(color) ? color : null;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatWhen(start: Date, timezone: string, locale = 'en'): string {
  const tag = locale === 'es' ? 'es-AR' : locale === 'pt' ? 'pt-BR' : 'en-US';
  return new Intl.DateTimeFormat(tag, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timezone,
  }).format(start);
}

/** HTML mínimo blanco/negro: hairline, mono, acento de marca opcional. */
export function renderBrandedHtml(opts: {
  heading: string;
  paragraphs: string[];
  brandColor?: string | null;
  logoUrl?: string | null;
  /** Línea chica sobre el título (default "zerosoft · cal"). */
  eyebrow?: string;
  /** HTML ya escapado, chico y en gris, arriba del pie (la línea de la app de escritorio, lib/desktop-email.ts). */
  note?: string | null;
}): string {
  const accent = safeHex(opts.brandColor) ?? '#000000';
  const logo =
    opts.logoUrl && /^(https:\/\/|http:\/\/|\/)/.test(opts.logoUrl)
      ? `<img src="${escapeHtml(opts.logoUrl)}" alt="" width="96" style="display:block;max-height:40px;width:auto;margin:0 0 24px;" />`
      : '';
  const paragraphs = opts.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#111111;">${p}</p>`,
    )
    .join('');
  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#ffffff;">
  <div style="max-width:520px;margin:0 auto;padding:40px 24px;font-family:${MONO_STACK};">
    ${logo}
    <p style="margin:0 0 4px;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#888888;">${escapeHtml(opts.eyebrow ?? 'zerosoft · cal')}</p>
    <h1 style="margin:0 0 24px;font-size:20px;font-weight:500;letter-spacing:-0.01em;color:#000000;border-bottom:2px solid ${accent};display:inline-block;padding-bottom:6px;">${escapeHtml(opts.heading)}</h1>
    ${paragraphs}
    ${opts.note ? `<p style="margin:24px 0 0;font-size:12px;line-height:1.6;color:#888888;">${opts.note}</p>` : ''}
    <p style="margin:32px 0 0;padding-top:16px;border-top:1px solid #e5e5e5;font-size:11px;color:#999999;">zerosoft.ai — software that costs zero</p>
  </div>
</body></html>`;
}

const REMINDER_COPY = {
  en: { subject: 'Reminder: {event} tomorrow', heading: 'Reminder', hi: 'Hi {name},', line: '<strong>{event}</strong> is coming up in about 24 hours.', where: 'Location', change: "Can't make it? <a href=\"{url}\">Reschedule or cancel</a>.", bye: 'See you then.' },
  es: { subject: 'Recordatorio: {event} mañana', heading: 'Recordatorio', hi: 'Hola {name},', line: '<strong>{event}</strong> es en unas 24 horas.', where: 'Lugar', change: '¿No podés? <a href=\"{url}\">Reprogramar o cancelar</a>.', bye: '¡Nos vemos!' },
  pt: { subject: 'Lembrete: {event} amanhã', heading: 'Lembrete', hi: 'Olá {name},', line: '<strong>{event}</strong> é daqui a cerca de 24 horas.', where: 'Local', change: 'Não vai poder? <a href=\"{url}\">Reagendar ou cancelar</a>.', bye: 'Até lá!' },
};

/** Recordatorio 24h antes para el invitee, en su idioma. */
export async function sendBookingReminder(opts: {
  to: string;
  guestName: string;
  eventTitle: string;
  start: Date;
  timezone: string;
  location: string;
  manageUrl?: string | null;
  locale?: string | null;
}): Promise<{ ok: boolean; provider?: string; error?: string }> {
  const lang = opts.locale === 'es' || opts.locale === 'pt' ? opts.locale : 'en';
  const c = REMINDER_COPY[lang];
  const fill = (tpl: string, v: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '');
  const strip = (h: string) => h.replace(/<[^>]+>/g, '');
  const paragraphs = [
    `${fill(c.hi, { name: escapeHtml(opts.guestName) })} ${fill(c.line, { event: escapeHtml(opts.eventTitle) })}`,
    `${escapeHtml(formatWhen(opts.start, opts.timezone, lang))} (${escapeHtml(opts.timezone)})`,
    ...(opts.location ? [`${c.where}: ${escapeHtml(opts.location)}`] : []),
    ...(opts.manageUrl ? [fill(c.change, { url: escapeHtml(opts.manageUrl) })] : []),
    c.bye,
  ];
  const sent = await sendEmail({
    to: opts.to,
    subject: fill(c.subject, { event: opts.eventTitle }),
    text: paragraphs.map(strip).join('\n\n') + (opts.manageUrl ? `\n\n${opts.manageUrl}` : ''),
    html: renderBrandedHtml({ heading: c.heading, paragraphs }),
  });
  return { ok: sent.ok, provider: sent.provider, error: sent.error };
}
