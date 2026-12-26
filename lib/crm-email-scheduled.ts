/**
 * CRM: emails 1:1 programados, como "Send later" en el composer de HubSpot. Quien escribe elige una hora; el email
 * queda en crm_scheduled_emails y el cron de cada minuto (y el tick horario, para self-host) lo manda en ese momento
 * por el mismo camino que "Enviar" (sendCrmEmailAndSave: su Gmail u Outlook, o el envío del sistema), con la
 * visibilidad del registro y del hilo revisada de nuevo al mandar.
 *
 * Cada email programado es de quien lo programó: solo esa persona lo ve, lo manda ya o lo cancela. Si al mandarlo
 * falla (el registro ya no existe o no lo ve, se desconectó el buzón...), queda como fallido con el motivo en la ficha
 * y le llega un aviso. Server-only.
 */
import { getDb } from './db';
import { dbNow, parseDbDate } from './crm-email';
import { checkSendAt } from './crm-email-schedule-shared';
import { noteMarkdownToText } from './crm-note-format';
import { createNotification } from './notifications';
import { localized } from './notification-copy';

export type ScheduledRecordType = 'contact' | 'company' | 'deal' | 'ticket';
export type ScheduledStatus = 'scheduled' | 'sending' | 'sent' | 'failed';

export interface CrmScheduledEmailRow {
  id: string;
  user_id: string;
  sender_id: string;
  from_email: string;
  record_type: ScheduledRecordType;
  record_id: string;
  to_emails: string;
  cc_emails: string;
  bcc_emails: string;
  subject: string;
  body: string;
  /** 'md' cuando el cuerpo es el markdown del composer con formato. */
  body_format?: string | null;
  signature: 0 | 1;
  tracking: 0 | 1 | null;
  thread_id: string | null;
  /** JSON con los ids de archivos del registro para adjuntar (vacío sin adjuntos). */
  attachments?: string | null;
  send_at: string;
  status: ScheduledStatus;
  error: string | null;
  email_id: string | null;
  claimed_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Lo que ve la ficha de un email programado (sin el workspace ni quién lo mandó). */
export interface ScheduledEmailView {
  id: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  /** El cuerpo en texto plano (sin las marcas de formato). */
  body: string;
  sendAt: string;
  status: 'scheduled' | 'failed';
  error: string | null;
  threadId: string | null;
  /** Cuántos archivos lleva adjuntos. */
  attachments: number;
}

/** Emails programados pendientes por persona y workspace: más que esto ya no es una agenda, es una campaña. */
export const SCHEDULED_PER_PERSON_MAX = 500;
/** Un envío que quedó en 'sending' más de esto (la función se cortó) pasa a fallido: no se reintenta a ciegas. */
export const STUCK_SENDING_MINUTES = 10;

const RECORD_HREF: Record<ScheduledRecordType, string> = { contact: 'contacts', company: 'companies', deal: 'deals', ticket: 'tickets' };

/** Los ids de archivos guardados con un email programado. Algo que no es una lista de textos cuenta como ninguno. */
export function scheduledAttachmentIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];
  } catch {
    return [];
  }
}

export function scheduledEmailView(row: CrmScheduledEmailRow): ScheduledEmailView {
  const at = parseDbDate(row.send_at);
  return {
    id: row.id,
    to: row.to_emails,
    cc: row.cc_emails,
    bcc: row.bcc_emails,
    subject: row.subject,
    body: row.body_format === 'md' ? noteMarkdownToText(row.body) : row.body,
    sendAt: at ? at.toISOString() : row.send_at,
    status: row.status === 'failed' ? 'failed' : 'scheduled',
    error: row.error,
    threadId: row.thread_id,
    attachments: scheduledAttachmentIds(row.attachments).length,
  };
}

export interface ScheduleEmailInput {
  senderId: string;
  fromEmail: string;
  recordType: ScheduledRecordType;
  recordId: string;
  to: string;
  cc?: string | null;
  bcc?: string | null;
  subject: string;
  body: string;
  bodyFormat?: 'text' | 'md';
  signature?: boolean;
  tracking?: boolean;
  threadId?: string | null;
  /** Ids de archivos del registro para adjuntar; quien llama ya revisó que son de ese registro. */
  attachments?: string[];
  sendAt: string | Date;
}

export type ScheduleEmailResult = { ok: true; scheduled: ScheduledEmailView } | { ok: false; error: string };

/**
 * Programa un email. Quien llama ya revisó que el registro y el hilo se vean y que las direcciones sirvan; acá van
 * la hora (al menos un minuto en el futuro, como mucho un año) y el tope por persona.
 */
export async function scheduleCrmEmail(userId: string, input: ScheduleEmailInput, now: Date = new Date()): Promise<ScheduleEmailResult> {
  const when = checkSendAt(input.sendAt, now);
  if (!when.ok) return { ok: false, error: when.error };
  const db = getDb();
  const pending = (await db
    .prepare("SELECT COUNT(*) AS n FROM crm_scheduled_emails WHERE user_id = ? AND sender_id = ? AND status IN ('scheduled', 'sending')")
    .get(userId, input.senderId)) as { n: number } | undefined;
  if (Number(pending?.n ?? 0) >= SCHEDULED_PER_PERSON_MAX) return { ok: false, error: 'too_many_scheduled' };
  const id = crypto.randomUUID();
  const ts = dbNow(now);
  await db
    .prepare(
      `INSERT INTO crm_scheduled_emails (id, user_id, sender_id, from_email, record_type, record_id, to_emails, cc_emails, bcc_emails,
         subject, body, body_format, signature, tracking, thread_id, attachments, send_at, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)`,
    )
    .run(
      id,
      userId,
      input.senderId,
      input.fromEmail,
      input.recordType,
      input.recordId,
      input.to,
      input.cc ?? '',
      input.bcc ?? '',
      input.subject,
      input.body,
      input.bodyFormat === 'md' ? 'md' : 'text',
      input.signature ? 1 : 0,
      input.tracking === undefined ? null : input.tracking ? 1 : 0,
      input.threadId ?? null,
      input.attachments?.length ? JSON.stringify(input.attachments) : '',
      dbNow(when.at),
      ts,
      ts,
    );
  const row = await getScheduledEmail(userId, input.senderId, id);
  return row ? { ok: true, scheduled: scheduledEmailView(row) } : { ok: false, error: 'not_found' };
}

async function getScheduledEmail(userId: string, senderId: string, id: string): Promise<CrmScheduledEmailRow | null> {
  return (
    ((await getDb()
      .prepare('SELECT * FROM crm_scheduled_emails WHERE id = ? AND user_id = ? AND sender_id = ?')
      .get(id, userId, senderId)) as CrmScheduledEmailRow | undefined) ?? null
  );
}

const RECORD_TABLE: Record<ScheduledRecordType, string> = { contact: 'crm_contacts', company: 'crm_companies', deal: 'crm_deals', ticket: 'crm_tickets' };

/** Si el registro existe en el workspace (la visibilidad por owner la revisa guardRecord). */
export async function scheduledRecordExists(userId: string, recordType: ScheduledRecordType, recordId: string): Promise<boolean> {
  return Boolean(await getDb().prepare(`SELECT 1 FROM ${RECORD_TABLE[recordType]} WHERE id = ? AND user_id = ?`).get(recordId, userId));
}

/** Los emails programados (y los que fallaron) de una persona en un registro, del próximo al último. */
export async function listScheduledEmails(
  userId: string,
  senderId: string,
  recordType: ScheduledRecordType,
  recordId: string,
): Promise<ScheduledEmailView[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT * FROM crm_scheduled_emails
       WHERE user_id = ? AND sender_id = ? AND record_type = ? AND record_id = ? AND status IN ('scheduled', 'sending', 'failed')
       ORDER BY send_at ASC, created_at ASC LIMIT 200`,
    )
    .all(userId, senderId, recordType, recordId)) as CrmScheduledEmailRow[];
  return rows.map(scheduledEmailView);
}

/** Cancela uno programado o descarta uno que falló. Lo que ya se está mandando no se cancela. */
export async function cancelScheduledEmail(userId: string, senderId: string, id: string): Promise<'ok' | 'not_found' | 'already_sending'> {
  const res = await getDb()
    .prepare("DELETE FROM crm_scheduled_emails WHERE id = ? AND user_id = ? AND sender_id = ? AND status IN ('scheduled', 'failed')")
    .run(id, userId, senderId);
  if (res.changes) return 'ok';
  return (await getScheduledEmail(userId, senderId, id)) ? 'already_sending' : 'not_found';
}

/** Cambia la hora de uno programado (o vuelve a programar uno que falló). */
export async function rescheduleEmail(
  userId: string,
  senderId: string,
  id: string,
  sendAt: string | Date,
  now: Date = new Date(),
): Promise<ScheduleEmailResult> {
  const when = checkSendAt(sendAt, now);
  if (!when.ok) return { ok: false, error: when.error };
  const res = await getDb()
    .prepare(
      `UPDATE crm_scheduled_emails SET send_at = ?, status = 'scheduled', error = NULL, updated_at = ?
       WHERE id = ? AND user_id = ? AND sender_id = ? AND status IN ('scheduled', 'failed')`,
    )
    .run(dbNow(when.at), dbNow(now), id, userId, senderId);
  const row = await getScheduledEmail(userId, senderId, id);
  if (!row) return { ok: false, error: 'not_found' };
  if (!res.changes) return { ok: false, error: 'already_sending' };
  return { ok: true, scheduled: scheduledEmailView(row) };
}

export type DeliverResult = { ok: true; emailId: string | null } | { ok: false; error: string };

/**
 * Manda una fila ya reclamada (status 'sending') y la cierra: 'sent' con el email que salió, o 'failed' con el
 * motivo y un aviso a quien la programó.
 */
async function deliverClaimed(row: CrmScheduledEmailRow): Promise<DeliverResult> {
  const db = getDb();
  let result: { ok: boolean; email?: { id: string }; error?: string };
  try {
    const { sendCrmEmailAndSave } = await import('./crm-workflows');
    result = await sendCrmEmailAndSave(row.user_id, {
      recordType: row.record_type,
      recordId: row.record_id,
      to: row.to_emails,
      cc: row.cc_emails || null,
      bcc: row.bcc_emails || null,
      subject: row.subject,
      body: row.body,
      bodyFormat: row.body_format === 'md' ? 'md' : 'text',
      signature: row.signature === 1,
      tracking: row.tracking === null ? undefined : row.tracking === 1,
      threadId: row.thread_id,
      attachments: scheduledAttachmentIds(row.attachments),
      fromEmail: row.from_email,
      senderId: row.sender_id,
    });
  } catch {
    result = { ok: false, error: 'send_failed' };
  }
  const ts = dbNow();
  if (result.ok) {
    await db
      .prepare("UPDATE crm_scheduled_emails SET status = 'sent', email_id = ?, error = NULL, updated_at = ? WHERE id = ? AND status = 'sending'")
      .run(result.email?.id ?? null, ts, row.id);
    return { ok: true, emailId: result.email?.id ?? null };
  }
  const error = (result.error ?? 'send_failed').slice(0, 100);
  await db
    .prepare("UPDATE crm_scheduled_emails SET status = 'failed', error = ?, updated_at = ? WHERE id = ? AND status = 'sending'")
    .run(error, ts, row.id);
  await notifyFailed(row).catch(() => null);
  return { ok: false, error };
}

async function notifyFailed(row: CrmScheduledEmailRow): Promise<void> {
  await createNotification({
    userId: row.sender_id,
    type: 'email_activity',
    title: localized('crmScheduledEmailFailed', { subject: row.subject || '(no subject)' }),
    body: localized('crmScheduledEmailFailedBody'),
    href: `/app/crm/${RECORD_HREF[row.record_type]}/${row.record_id}?tab=activity`,
    sourceType: 'crm_scheduled_email',
    sourceId: row.id,
  });
}

/** "Enviar ahora" de uno programado (o reintentar uno que falló): lo reclama y lo manda en el momento. */
export async function sendScheduledNow(userId: string, senderId: string, id: string): Promise<DeliverResult> {
  const db = getDb();
  const claim = await db
    .prepare(
      `UPDATE crm_scheduled_emails SET status = 'sending', claimed_at = ?, error = NULL, updated_at = ?
       WHERE id = ? AND user_id = ? AND sender_id = ? AND status IN ('scheduled', 'failed')`,
    )
    .run(dbNow(), dbNow(), id, userId, senderId);
  const row = await getScheduledEmail(userId, senderId, id);
  if (!row) return { ok: false, error: 'not_found' };
  if (!claim.changes) return { ok: false, error: 'already_sending' };
  return deliverClaimed(row);
}

/**
 * Cron: manda los programados vencidos. Cada fila se reclama con compare-and-set (status 'scheduled' → 'sending'),
 * así dos corridas que se pisan nunca mandan el mismo email dos veces. Lo que quedó en 'sending' de una corrida que
 * se cortó pasa a fallido (puede haber salido: no se manda de nuevo sin que la persona lo pida).
 */
export async function processScheduledEmails(
  opts: { limit?: number; budgetMs?: number; now?: Date } = {},
): Promise<{ sent: number; failed: number }> {
  const db = getDb();
  const start = Date.now();
  const now = opts.now ?? new Date();
  const stuck = (await db
    .prepare("SELECT * FROM crm_scheduled_emails WHERE status = 'sending' AND claimed_at < ? LIMIT 100")
    .all(dbNow(new Date(now.getTime() - STUCK_SENDING_MINUTES * 60_000)))) as CrmScheduledEmailRow[];
  for (const row of stuck) {
    const res = await db
      .prepare("UPDATE crm_scheduled_emails SET status = 'failed', error = 'interrupted', updated_at = ? WHERE id = ? AND status = 'sending' AND claimed_at = ?")
      .run(dbNow(now), row.id, row.claimed_at);
    if (res.changes) await notifyFailed(row).catch(() => null);
  }

  // Los que ya salieron quedan un mes (el email en sí vive en crm_emails) y después se borran.
  await db
    .prepare("DELETE FROM crm_scheduled_emails WHERE status = 'sent' AND updated_at < ?")
    .run(dbNow(new Date(now.getTime() - 30 * 86_400_000)));

  const due = (await db
    .prepare("SELECT * FROM crm_scheduled_emails WHERE status = 'scheduled' AND send_at <= ? ORDER BY send_at ASC LIMIT ?")
    .all(dbNow(now), Math.min(Math.max(opts.limit ?? 50, 1), 500))) as CrmScheduledEmailRow[];
  let sent = 0;
  let failed = 0;
  for (const row of due) {
    if (opts.budgetMs && Date.now() - start > opts.budgetMs) break;
    const claimedAt = dbNow();
    const claim = await db
      .prepare("UPDATE crm_scheduled_emails SET status = 'sending', claimed_at = ?, updated_at = ? WHERE id = ? AND status = 'scheduled' AND send_at <= ?")
      .run(claimedAt, claimedAt, row.id, dbNow(now));
    if (!claim.changes) continue;
    const res = await deliverClaimed({ ...row, status: 'sending', claimed_at: claimedAt });
    if (res.ok) sent += 1;
    else failed += 1;
  }
  return { sent, failed };
}
