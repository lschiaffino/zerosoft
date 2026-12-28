/**
 * CRM, recordatorios de tareas (bloque A3), como el "Send reminder" de
 * HubSpot: a la hora elegida, quien tiene la tarea (sin owner, el dueño del
 * workspace) recibe un aviso in-app y un email. Lo corre el cron de cada
 * minuto; cada recordatorio se reclama (reminder_sent_at) antes de salir, así
 * dos corridas no avisan dos veces. Un email que no salió y se puede
 * reintentar queda en reminder_email_retry y sale en el próximo minuto (solo
 * el email). Server-only.
 *
 * Solo le llega a quien hoy puede ver la tarea: sigue en el workspace, usa el
 * CRM y ve los registros asociados (contacto, empresa, deal, lead, registro de
 * objeto). Si la tarea salió de un chat de Lines que esa persona no ve, el
 * aviso va con el marcador en lugar del título. No se escribe nada de la
 * tarea en los logs.
 */
import { personCanUseApp } from './workspace-apps';
import { getDb, type CrmActivityRow } from './db';
import { canSeeActivity, ownerScopeFor } from './crm-visibility';
import { createCrmNotification, crmNotifyAllows } from './crm-notify-prefs';
import { emailContentKey, escapeHtml, formatWhen, renderBrandedHtml, sendEmail, type SendEmailResult } from './email';
import { EMAIL_THREW, emailRetryAfterFailure, emailRetryDueSql, emailRetryValue, logEmailGivenUp, parseEmailRetry, pauseAfterEmailFailure, withinEmailRetry } from './email-retry';

type MailLocale = 'en' | 'es' | 'pt';

const COPY: Record<MailLocale, { title: string; heading: string; due: string; noDue: string; open: string }> = {
  en: {
    title: 'Task reminder: {subject}',
    heading: 'Task reminder',
    due: 'Due {when}.',
    noDue: 'No due date.',
    open: 'Open the task',
  },
  es: {
    title: 'Recordatorio de tarea: {subject}',
    heading: 'Recordatorio de tarea',
    due: 'Vence el {when}.',
    noDue: 'Sin fecha de vencimiento.',
    open: 'Abrir la tarea',
  },
  pt: {
    title: 'Lembrete de tarefa: {subject}',
    heading: 'Lembrete de tarefa',
    due: 'Vence em {when}.',
    noDue: 'Sem data de vencimento.',
    open: 'Abrir a tarefa',
  },
};

function mailLocale(l: string | null | undefined): MailLocale {
  return l === 'es' || l === 'pt' ? l : 'en';
}

function fill(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}

function baseUrl(): string {
  return (process.env.NEXTAUTH_URL ?? 'https://zerosoft.ai').replace(/\/$/, '');
}

function nowSql(at: Date): string {
  return at.toISOString().slice(0, 19).replace('T', ' ');
}

function parseUtc(v: string): Date {
  const norm = v.trim().replace('T', ' ');
  const full = /^\d{4}-\d{2}-\d{2}$/.test(norm) ? `${norm} 00:00:00` : norm.length === 16 ? `${norm}:00` : norm.slice(0, 19);
  return new Date(`${full.replace(' ', 'T')}Z`);
}

/**
 * ¿La persona ve hoy esta tarea? Sigue en el workspace con el CRM, y ve sus
 * registros, su lead y su registro de objeto.
 */
export async function reminderRecipientSees(task: CrmActivityRow, personId: string): Promise<boolean> {
  const ws = task.user_id;
  const access = await personCanUseApp(ws, personId, 'crm');
  if (!access) return false;
  const scope = await ownerScopeFor({ workspaceId: ws, personId, role: access.role });
  // canSeeActivity ya mira contacto, empresa, deal, lead y registro de objeto (misma regla que el índice).
  return canSeeActivity(ws, task.id, scope);
}

/**
 * El aviso de un recordatorio para quien tiene la tarea, si hoy la ve (null si no). De un chat de Lines que la persona
 * no ve: el marcador en lugar del título, sin notas.
 */
async function reminderFor(task: CrmActivityRow) {
  const db = getDb();
  const personId = task.owner_id ?? task.user_id;
  if (!(await reminderRecipientSees(task, personId).catch(() => false))) return null;
  const person = (await db.prepare('SELECT email, locale, time_zone FROM users WHERE id = ?').get(personId)) as
    | { email: string | null; locale: string | null; time_zone: string | null }
    | undefined;
  if (!person) return null;
  const L = COPY[mailLocale(person.locale)];
  const { personChatReader, noChatReader, redactChatTask } = await import('./crm-chat-privacy');
  const reader = await personChatReader(task.user_id, personId, person.locale).catch(() => noChatReader(task.user_id, person.locale));
  const shown = await redactChatTask(task.user_id, task, reader);
  const subject = shown.subject.trim() || '—';
  const href = `/app/crm/tasks/${task.id}`;
  const when = task.due_at ? formatWhen(parseUtc(task.due_at), person.time_zone || 'UTC', mailLocale(person.locale)) : '';
  const dueLine = when ? fill(L.due, { when }) : L.noDue;
  const url = `${baseUrl()}/${mailLocale(person.locale)}${href}`;
  const mail = {
    subject: fill(L.title, { subject }).slice(0, 200),
    text: `${subject}\n\n${dueLine}\n\n${L.open}: ${url}`,
    html: renderBrandedHtml({
      heading: L.heading,
      paragraphs: [`<strong>${escapeHtml(subject)}</strong>`, escapeHtml(dueLine), `<a href="${escapeHtml(url)}">${escapeHtml(L.open)}</a>`],
    }),
  };
  return { personId, email: person.email, title: fill(L.title, { subject }).slice(0, 300), dueLine, href, mail };
}

/** El email: la clave es de la tarea, la hora del recordatorio y lo que dice (un reintento del mismo no se repite). */
function sendReminderEmail(to: string, task: CrmActivityRow, mail: { subject: string; text: string; html: string }): Promise<SendEmailResult> {
  return sendEmail({ to, ...mail, idempotencyKey: emailContentKey('crm-task-reminder', [task.id, task.reminder_at ?? ''], { to, ...mail }) }).catch(
    () => EMAIL_THREW,
  );
}

/**
 * Manda los recordatorios vencidos. Devuelve cuántos salieron.
 *
 * Si el email no sale y se puede reintentar, queda pendiente en reminder_email_retry (lib/email-retry.ts): el próximo
 * minuto manda solo el email (el aviso en la app ya salió), con los mismos chequeos. Con Resend sin contestar, los
 * avisos en la app siguen y los emails de esta vuelta quedan para el próximo minuto.
 */
export async function fireTaskReminders(opts: { limit?: number; now?: Date } = {}): Promise<number> {
  const db = getDb();
  const at = opts.now ?? new Date();
  const now = nowSql(at);
  const limit = Math.min(Math.max(opts.limit ?? 200, 1), 1000);
  let emailDown = await retryReminderEmails(at, limit);
  const rows = (await db
    .prepare(
      `SELECT * FROM crm_activities
       WHERE reminder_at IS NOT NULL AND reminder_sent_at IS NULL AND reminder_at <= ? AND type = 'task' AND done = 0
       ORDER BY reminder_at ASC LIMIT ?`,
    )
    .all(now, limit)) as CrmActivityRow[];
  let fired = 0;
  for (const task of rows) {
    const claimed = await db
      .prepare('UPDATE crm_activities SET reminder_sent_at = ? WHERE id = ? AND reminder_sent_at IS NULL AND reminder_at = ?')
      .run(now, task.id, task.reminder_at ?? '');
    if (!claimed.changes) continue;
    const n = await reminderFor(task);
    if (!n) continue;
    fired++;
    await createCrmNotification('taskDue', {
      userId: n.personId,
      type: 'crm_task_reminder',
      title: n.title,
      body: n.dueLine,
      href: n.href,
      sourceType: 'crm_activity',
      sourceId: task.id,
    }).catch(() => null);
    if (!n.email || !(await crmNotifyAllows(n.personId, 'taskDue', 'email'))) continue;
    const res = emailDown ? null : await sendReminderEmail(n.email, task, n.mail);
    if (res?.ok) continue;
    if (!res || res.retryable) {
      // Pendiente solo si el recordatorio sigue siendo este (si se movió, el de la hora nueva sale solo).
      await db
        .prepare('UPDATE crm_activities SET reminder_email_retry = ? WHERE id = ? AND reminder_sent_at = ? AND reminder_at = ?')
        .run(emailRetryValue(emailRetryAfterFailure({ since: at.toISOString(), for: task.reminder_at ?? '' }, at)), task.id, now, task.reminder_at ?? '');
    } else {
      logEmailGivenUp('crm-task-reminder', res);
    }
    if (res && (await pauseAfterEmailFailure(res))) emailDown = true;
  }
  return fired;
}

/**
 * Los emails de recordatorios que quedaron pendientes: solo el email, si la persona todavía ve la tarea. Devuelve
 * true si Resend sigue sin contestar (los nuevos de esta corrida esperan al próximo minuto).
 */
async function retryReminderEmails(at: Date, limit: number): Promise<boolean> {
  const db = getDb();
  const rows = (await db
    .prepare(`SELECT * FROM crm_activities WHERE reminder_email_retry IS NOT NULL AND ${emailRetryDueSql('reminder_email_retry')} LIMIT ?`)
    .all(at.toISOString(), limit)) as Array<
    CrmActivityRow & { reminder_email_retry: string }
  >;
  for (const task of rows) {
    const claim = await db
      .prepare('UPDATE crm_activities SET reminder_email_retry = NULL WHERE id = ? AND reminder_email_retry = ?')
      .run(task.id, task.reminder_email_retry);
    if (!claim.changes) continue;
    const pending = parseEmailRetry(task.reminder_email_retry);
    // Ya no se manda: pasó un día, el recordatorio se movió o se sacó, o la tarea se completó.
    if (!pending || !withinEmailRetry(pending.since, at) || !task.reminder_at || pending.for !== task.reminder_at || task.reminder_sent_at !== nowSql(new Date(pending.since)) || task.done) continue;
    const n = await reminderFor(task);
    if (!n?.email || !(await crmNotifyAllows(n.personId, 'taskDue', 'email'))) continue;
    const res = await sendReminderEmail(n.email, task, n.mail);
    if (res.ok) continue;
    if (res.retryable) {
      await db
        .prepare('UPDATE crm_activities SET reminder_email_retry = ? WHERE id = ? AND reminder_email_retry IS NULL AND reminder_at = ? AND reminder_sent_at IS NOT NULL')
        .run(emailRetryValue(emailRetryAfterFailure(pending, at)), task.id, task.reminder_at);
    } else {
      logEmailGivenUp('crm-task-reminder', res);
    }
    if (await pauseAfterEmailFailure(res)) return true;
  }
  return false;
}
