/**
 * Notes — recordatorios con fecha y hora (uno por nota, como Evernote).
 *
 * Al vencer, /api/cron/minute (y el tick horario, para self-host) crea una
 * notificación in-app para la persona dueña de la nota y le manda un email.
 * Cada fila se reclama con un compare-and-set de sent_at (y el remind_at
 * leído): dos crons a la vez no avisan dos veces, y si la persona movió el
 * recordatorio mientras tanto, el claim viejo no lo pisa. Las notas en la
 * papelera no avisan. Un email que no salió y se puede reintentar queda en
 * email_retry y sale en el próximo minuto (solo el email).
 */
import { personCanUseApp } from './workspace-apps';
import { getDb } from './db';
import { emailContentKey, escapeHtml, formatWhen, renderBrandedHtml, sendEmail, type SendEmailResult } from './email';
import { EMAIL_THREW, emailRetryAfterFailure, emailRetryDueSql, emailRetryValue, logEmailGivenUp, parseEmailRetry, pauseAfterEmailFailure, withinEmailRetry } from './email-retry';
import { createNotification } from './notifications';
import { siteUrl } from './board-urls';
import { makeSnippet } from './notes-types';
import en from '@/messages/en/notes.json';
import es from '@/messages/es/notes.json';
import pt from '@/messages/pt/notes.json';

export type ReminderLocale = 'en' | 'es' | 'pt';

type ReminderStrings = typeof en.reminderEmail;

const STRINGS: Record<ReminderLocale, ReminderStrings> = {
  en: en.reminderEmail,
  es: { ...en.reminderEmail, ...es.reminderEmail },
  pt: { ...en.reminderEmail, ...pt.reminderEmail },
};

/** Hasta cuánto en el futuro se acepta un recordatorio. */
export const REMINDER_MAX_AHEAD_MS = 10 * 365 * 86_400_000;
/** Margen hacia atrás (relojes desfasados, "en 1 minuto"). */
export const REMINDER_PAST_GRACE_MS = 60_000;

export interface NoteReminder {
  at: string;
  sent_at: string | null;
}

interface Owner {
  workspaceId: string;
  personId: string;
}

export function reminderLocale(raw: string | null | undefined): ReminderLocale {
  return raw === 'es' || raw === 'pt' ? raw : 'en';
}

/** Zona horaria IANA válida (para el email) o UTC. */
export function safeTimezone(raw: string | null | undefined): string {
  if (!raw) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: raw });
    return raw;
  } catch {
    return 'UTC';
  }
}

export class ReminderError extends Error {
  constructor(public code: 'invalid_date' | 'reminder_in_past' | 'note_not_found' | 'note_trashed') {
    super(code);
  }
}

export async function getNoteReminder(owner: Owner, noteId: string): Promise<NoteReminder | null> {
  const row = (await getDb()
    .prepare('SELECT remind_at, sent_at FROM note_reminders WHERE note_id = ? AND workspace_id = ? AND person_id = ?')
    .get(noteId, owner.workspaceId, owner.personId)) as { remind_at: string; sent_at: string | null } | undefined;
  return row ? { at: row.remind_at, sent_at: row.sent_at } : null;
}

/** Crea o mueve el recordatorio de la nota (vuelve a quedar pendiente). */
export async function setNoteReminder(
  owner: Owner,
  noteId: string,
  input: { at: string; timezone?: string | null; locale?: string | null },
  now = new Date(),
): Promise<NoteReminder> {
  const at = new Date(input.at);
  if (!Number.isFinite(at.getTime())) throw new ReminderError('invalid_date');
  if (at.getTime() < now.getTime() - REMINDER_PAST_GRACE_MS) throw new ReminderError('reminder_in_past');
  if (at.getTime() > now.getTime() + REMINDER_MAX_AHEAD_MS) throw new ReminderError('invalid_date');
  const db = getDb();
  const note = (await db
    .prepare('SELECT trashed_at FROM notes WHERE id = ? AND workspace_id = ? AND person_id = ?')
    .get(noteId, owner.workspaceId, owner.personId)) as { trashed_at: string | null } | undefined;
  if (!note) throw new ReminderError('note_not_found');
  if (note.trashed_at) throw new ReminderError('note_trashed');
  const iso = at.toISOString();
  const ts = now.toISOString();
  await db
    .prepare(
      `INSERT INTO note_reminders (note_id, workspace_id, person_id, remind_at, timezone, locale, sent_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)
       ON CONFLICT(note_id) DO UPDATE SET remind_at = excluded.remind_at, timezone = excluded.timezone,
         locale = excluded.locale, sent_at = NULL, updated_at = excluded.updated_at`,
    )
    .run(noteId, owner.workspaceId, owner.personId, iso, safeTimezone(input.timezone), reminderLocale(input.locale), ts, ts);
  return { at: iso, sent_at: null };
}

export async function clearNoteReminder(owner: Owner, noteId: string): Promise<boolean> {
  const res = await getDb()
    .prepare('DELETE FROM note_reminders WHERE note_id = ? AND workspace_id = ? AND person_id = ?')
    .run(noteId, owner.workspaceId, owner.personId);
  return res.changes > 0;
}

function fill(s: string, vars: Record<string, string>): string {
  let out = s;
  for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(v);
  return out;
}

export interface DueReminder {
  note_id: string;
  person_id: string;
  remind_at: string;
  timezone: string;
  locale: string;
  title: string;
  body_text: string;
  email: string | null;
}

/** Asunto, texto y HTML del email de un recordatorio. */
export function buildReminderEmail(r: DueReminder, link: string): { subject: string; text: string; html: string } {
  const s = STRINGS[reminderLocale(r.locale)];
  const title = r.title.trim() || s.untitled;
  const when = formatWhen(new Date(r.remind_at), safeTimezone(r.timezone), reminderLocale(r.locale));
  const snippet = makeSnippet(r.body_text, 280);
  const subject = fill(s.subject, { title });
  const text = [fill(s.body, { title, when }), '', ...(snippet ? [snippet, ''] : []), `${s.open}: ${link}`, '', s.why].join('\n');
  const html = renderBrandedHtml({
    heading: s.heading,
    eyebrow: 'zerosoft · notes',
    paragraphs: [
      escapeHtml(fill(s.body, { title, when })),
      ...(snippet ? [`<span style="display:block;border-left:2px solid #e5e5e5;padding:2px 0 2px 12px;">${escapeHtml(snippet)}</span>`] : []),
      `<a href="${escapeHtml(link)}">${escapeHtml(s.open)}</a>`,
      `<span style="color:#888888;font-size:12px;">${escapeHtml(s.why)}</span>`,
    ],
  });
  return { subject, text, html };
}

/** Link absoluto a la nota (en el idioma del recordatorio). */
export function reminderLink(r: Pick<DueReminder, 'note_id' | 'locale'>): string {
  return `${siteUrl()}/${reminderLocale(r.locale)}/app/notes?note=${encodeURIComponent(r.note_id)}`;
}

const DUE_COLUMNS = 'r.note_id, r.person_id, r.remind_at, r.timezone, r.locale, n.title, n.body_text, u.email, n.person_id AS note_owner, n.workspace_id';
const DUE_FROM = 'note_reminders r JOIN notes n ON n.id = r.note_id LEFT JOIN users u ON u.id = r.person_id';
type DueRow = DueReminder & { note_owner: string; workspace_id: string };

/** El texto de la nota solo le llega a quien hoy es su dueño, sigue en el workspace y tiene Notes (Miembros y Apps). */
async function mayRemind(r: DueRow): Promise<boolean> {
  if (r.person_id !== r.note_owner) return false;
  return !!(await personCanUseApp(r.workspace_id, r.person_id, 'notes'));
}

/** El email del recordatorio: la clave es de la nota, su hora y lo que dice (un reintento del mismo no se repite). */
function sendReminderEmail(to: string, r: DueRow): Promise<SendEmailResult> {
  const mail = buildReminderEmail(r, reminderLink(r));
  return sendEmail({ to, ...mail, idempotencyKey: emailContentKey('note-reminder', [r.note_id, r.remind_at], { to, ...mail }) }).catch(() => EMAIL_THREW);
}

/**
 * Dispara los recordatorios vencidos. Devuelve cuántos se avisaron.
 *
 * Si el email no sale y se puede reintentar, queda pendiente en email_retry (lib/email-retry.ts): el próximo minuto
 * manda solo el email (el aviso en la app ya salió). Con Resend sin contestar, los avisos en la app siguen y los
 * emails de esta vuelta quedan para el próximo minuto.
 */
export async function fireNoteReminders(opts: { limit?: number; now?: Date } = {}): Promise<number> {
  const db = getDb();
  const at = opts.now ?? new Date();
  const now = at.toISOString();
  const limit = Math.min(Math.max(opts.limit ?? 200, 1), 1000);
  let emailDown = await retryNoteReminderEmails(at, limit);
  const rows = (await db
    .prepare(
      `SELECT ${DUE_COLUMNS} FROM ${DUE_FROM}
       WHERE r.sent_at IS NULL AND r.remind_at <= ? AND n.trashed_at IS NULL
       ORDER BY r.remind_at ASC LIMIT ?`,
    )
    .all(now, limit)) as DueRow[];
  let fired = 0;
  for (const r of rows) {
    const claimed = await db
      .prepare('UPDATE note_reminders SET sent_at = ? WHERE note_id = ? AND sent_at IS NULL AND remind_at = ?')
      .run(now, r.note_id, r.remind_at);
    if (!claimed.changes) continue;
    if (!(await mayRemind(r))) continue;
    fired++;
    const s = STRINGS[reminderLocale(r.locale)];
    const title = r.title.trim() || s.untitled;
    await createNotification({
      userId: r.person_id,
      type: 'note_reminder',
      title: fill(s.notification, { title }),
      body: makeSnippet(r.body_text) || undefined,
      href: `/app/notes?note=${encodeURIComponent(r.note_id)}`,
      sourceType: 'note',
      sourceId: r.note_id,
    }).catch(() => undefined);
    if (!r.email) continue;
    const res = emailDown ? null : await sendReminderEmail(r.email, r);
    if (res?.ok) continue;
    if (!res || res.retryable) {
      // Pendiente solo si el recordatorio sigue siendo este (si se movió, el de la hora nueva sale solo).
      await db
        .prepare('UPDATE note_reminders SET email_retry = ? WHERE note_id = ? AND sent_at = ? AND remind_at = ?')
        .run(emailRetryValue(emailRetryAfterFailure({ since: now, for: r.remind_at }, at)), r.note_id, now, r.remind_at);
    } else {
      logEmailGivenUp('note-reminder', res);
    }
    if (res && (await pauseAfterEmailFailure(res))) emailDown = true;
  }
  return fired;
}

/**
 * Los emails de recordatorios que quedaron pendientes: solo el email, con los mismos chequeos. Devuelve true si
 * Resend sigue sin contestar (los nuevos de esta corrida esperan al próximo minuto).
 */
async function retryNoteReminderEmails(at: Date, limit: number): Promise<boolean> {
  const db = getDb();
  const rows = (await db
    .prepare(`SELECT ${DUE_COLUMNS}, r.sent_at, r.email_retry, n.trashed_at FROM ${DUE_FROM} WHERE r.email_retry IS NOT NULL AND ${emailRetryDueSql('r.email_retry')} LIMIT ?`)
    .all(at.toISOString(), limit)) as Array<DueRow & { sent_at: string | null; email_retry: string; trashed_at: string | null }>;
  for (const r of rows) {
    const claim = await db.prepare('UPDATE note_reminders SET email_retry = NULL WHERE note_id = ? AND email_retry = ?').run(r.note_id, r.email_retry);
    if (!claim.changes) continue;
    const pending = parseEmailRetry(r.email_retry);
    // Ya no se manda: pasó un día, el recordatorio se movió o la nota está en la papelera.
    if (!pending || !withinEmailRetry(pending.since, at) || pending.for !== r.remind_at || r.sent_at !== pending.since || r.trashed_at || !r.email) continue;
    if (!(await mayRemind(r))) continue;
    const res = await sendReminderEmail(r.email, r);
    if (res.ok) continue;
    if (res.retryable) {
      await db
        .prepare('UPDATE note_reminders SET email_retry = ? WHERE note_id = ? AND email_retry IS NULL AND remind_at = ? AND sent_at IS NOT NULL')
        .run(emailRetryValue(emailRetryAfterFailure(pending, at)), r.note_id, r.remind_at);
    } else {
      logEmailGivenUp('note-reminder', res);
    }
    if (await pauseAfterEmailFailure(res)) return true;
  }
  return false;
}
