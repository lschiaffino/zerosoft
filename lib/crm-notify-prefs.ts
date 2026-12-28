/**
 * Avisos del CRM por persona (crm_notify_prefs): qué evento le llega a la
 * bandeja de avisos y cuál por email. Server-only. La lista de eventos y los
 * valores por defecto están en lib/crm-notify-prefs-shared.ts.
 *
 * createCrmNotification es la puerta de los avisos del CRM: crea el aviso si
 * la persona tiene la bandeja prendida para ese evento y, si prendió el email
 * de un evento que no manda el suyo, le manda uno corto con el mismo texto.
 * Los eventos que ya mandan su email (menciones, recordatorios) preguntan
 * crmNotifyAllows(…, 'email') antes de mandarlo.
 */
import { getDb } from './db';
import { appSender, escapeHtml, renderBrandedHtml, sendEmail } from './email';
import { createNotification, createNotificationUnlessUnread, type NotificationCreatePayload } from './notifications';
import { recipientLocale, renderForRecipient } from './notification-copy';
import type { NotificationRow } from './db';
import { rateLimit } from './rate-limit';
import {
  OWN_EMAIL_EVENTS,
  crmNotifyPrefsDiff,
  defaultCrmNotifyPrefs,
  mergeCrmNotifyPrefs,
  type CrmNotifyChannel,
  type CrmNotifyEvent,
  type CrmNotifyPrefs,
} from './crm-notify-prefs-shared';

export async function getCrmNotifyPrefs(personId: string): Promise<CrmNotifyPrefs> {
  const row = (await getDb().prepare('SELECT prefs FROM crm_notify_prefs WHERE user_id = ?').get(personId)) as { prefs: string } | undefined;
  let saved: unknown = {};
  try {
    saved = JSON.parse(row?.prefs ?? '{}');
  } catch {
    saved = {};
  }
  return mergeCrmNotifyPrefs(defaultCrmNotifyPrefs(), saved);
}

/** Cambia lo que viene (parcial) y guarda solo lo que difiere del valor por defecto. */
export async function setCrmNotifyPrefs(personId: string, patch: unknown): Promise<CrmNotifyPrefs> {
  const next = mergeCrmNotifyPrefs(await getCrmNotifyPrefs(personId), patch);
  await getDb()
    .prepare(
      `INSERT INTO crm_notify_prefs (user_id, prefs, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET prefs = excluded.prefs, updated_at = excluded.updated_at`,
    )
    .run(personId, JSON.stringify(crmNotifyPrefsDiff(next)));
  return next;
}

export async function crmNotifyAllows(personId: string, event: CrmNotifyEvent, channel: CrmNotifyChannel): Promise<boolean> {
  return (await getCrmNotifyPrefs(personId))[event][channel];
}

/** Emails cortos por persona y evento por hora (después, solo la bandeja). */
const EMAILS_PER_HOUR = 30;

function baseUrl(): string {
  return (process.env.NEXTAUTH_URL ?? 'https://zerosoft.ai').replace(/\/$/, '');
}

const OPEN: Record<'en' | 'es' | 'pt', string> = { en: 'Open in zerosoft', es: 'Abrir en zerosoft', pt: 'Abrir no zerosoft' };
const FOOTER: Record<'en' | 'es' | 'pt', string> = {
  en: 'You get this email because you turned it on in CRM settings › Notifications.',
  es: 'Te llega este email porque lo prendiste en Ajustes del CRM › Avisos.',
  pt: 'Você recebe este email porque o ativou em Configurações do CRM › Avisos.',
};

/** El email corto de un aviso (para los eventos que no mandan el suyo). Nunca lanza. */
async function sendNotificationEmail(payload: NotificationCreatePayload): Promise<void> {
  try {
    const person = (await getDb().prepare('SELECT email FROM users WHERE id = ?').get(payload.userId)) as { email: string | null } | undefined;
    if (!person?.email) return;
    const locale = await recipientLocale(payload.userId);
    const [title, body] = await renderForRecipient(payload.userId, [payload.title, payload.body]);
    const url = payload.href ? `${baseUrl()}/${locale}${payload.href.startsWith('/') ? payload.href : `/${payload.href}`}` : `${baseUrl()}/${locale}/app/crm`;
    const subject = (title ?? '').slice(0, 200);
    await sendEmail({
      from: appSender(),
      to: person.email,
      subject,
      text: [subject, body ?? '', `${OPEN[locale]}: ${url}`, FOOTER[locale]].filter(Boolean).join('\n\n'),
      html: renderBrandedHtml({
        heading: subject,
        eyebrow: 'zerosoft · crm',
        paragraphs: [
          ...(body ? [escapeHtml(body).replace(/\n/g, '<br>')] : []),
          `<a href="${escapeHtml(url)}">${escapeHtml(OPEN[locale])}</a>`,
        ],
        note: escapeHtml(FOOTER[locale]),
      }),
    });
  } catch {
    /* el email no frena el aviso */
  }
}

/**
 * Un aviso del CRM según lo que eligió quien lo recibe: a la bandeja si la
 * tiene prendida para el evento, y por email (corto) si lo prendió y el evento
 * no manda el suyo. `unlessUnread`: no repite uno sin leer del mismo origen.
 * null si no se creó en la bandeja.
 */
export async function createCrmNotification(
  event: CrmNotifyEvent,
  payload: NotificationCreatePayload,
  opts: { unlessUnread?: boolean } = {},
): Promise<NotificationRow | null> {
  const prefs = (await getCrmNotifyPrefs(payload.userId))[event];
  let row: NotificationRow | null = null;
  if (prefs.inbox) row = opts.unlessUnread ? await createNotificationUnlessUnread(payload) : await createNotification(payload);
  // Sin repetir: con unlessUnread, si ya había uno sin leer en la bandeja, tampoco sale otro email.
  const repeated = opts.unlessUnread && prefs.inbox && !row;
  if (prefs.email && !OWN_EMAIL_EVENTS.has(event) && !repeated) {
    // Tope por persona y evento: una tanda de cambios no se vuelve una tanda de emails.
    if ((await rateLimit(`crm-notify-email:${payload.userId}:${event}`, EMAILS_PER_HOUR, 3600)).ok) await sendNotificationEmail(payload);
  }
  return row;
}
