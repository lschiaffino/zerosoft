/**
 * CRM: borradores de email guardados, como los "drafts" del composer de HubSpot. Quien escribe un email en una ficha
 * y lo deja (cierra el composer o toca Guardar borrador) lo encuentra al volver a abrir el composer de esa ficha,
 * en cualquier dispositivo. Hay un borrador por persona y por registro, y es de quien lo escribió: nadie más lo ve.
 *
 * No se guarda en cada tecla: una escritura al guardar o al cerrar, y una al mandar el email (que lo borra).
 * Server-only.
 */
import { z } from 'zod';
import { getDb } from './db';
import { dbNow, parseDbDate } from './crm-email';
import { scheduledAttachmentIds } from './crm-email-scheduled';
import { sanitizeNoteMarkdown } from './crm-note-format';

export type DraftRecordType = 'contact' | 'company' | 'deal' | 'ticket';

export const draftRecordSchema = z.object({
  recordType: z.enum(['contact', 'company', 'deal', 'ticket']),
  recordId: z.string().trim().min(1).max(100),
});

/** Lo que se guarda: los mismos topes que el envío, pero nada es obligatorio (un borrador puede estar a medias). */
export const emailDraftSchema = draftRecordSchema.extend({
  to: z.string().trim().max(2000).optional(),
  cc: z.string().trim().max(2000).optional(),
  bcc: z.string().trim().max(2000).optional(),
  subject: z.string().trim().max(500).optional(),
  /** Markdown del editor con formato. */
  body: z.string().max(20000).optional(),
  threadId: z.string().max(200).nullable().optional(),
  /** Ids de archivos del registro adjuntos. */
  attachments: z.array(z.string().trim().min(1).max(100)).max(10).optional(),
});
export type EmailDraftInput = z.infer<typeof emailDraftSchema>;

interface DraftRow {
  id: string;
  to_emails: string;
  cc_emails: string;
  bcc_emails: string;
  subject: string;
  body: string;
  thread_id: string | null;
  attachments: string;
  updated_at: string;
}

export interface EmailDraftView {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  threadId: string | null;
  attachments: string[];
  updatedAt: string;
}

function view(row: DraftRow): EmailDraftView {
  const at = parseDbDate(row.updated_at);
  return {
    to: row.to_emails,
    cc: row.cc_emails,
    bcc: row.bcc_emails,
    subject: row.subject,
    body: row.body,
    threadId: row.thread_id,
    attachments: scheduledAttachmentIds(row.attachments),
    updatedAt: at ? at.toISOString() : row.updated_at,
  };
}

const WHERE = 'user_id = ? AND sender_id = ? AND record_type = ? AND record_id = ?';

/** El borrador de esa persona en ese registro, o null. */
export async function getEmailDraft(workspaceId: string, personId: string, recordType: DraftRecordType, recordId: string): Promise<EmailDraftView | null> {
  const row = (await getDb().prepare(`SELECT * FROM crm_email_drafts WHERE ${WHERE}`).get(workspaceId, personId, recordType, recordId)) as DraftRow | undefined;
  return row ? view(row) : null;
}

/** ¿Tiene algo que valga la pena guardar? Solo el destinatario (que el composer ya trae puesto) no cuenta. */
export function draftHasContent(d: Pick<EmailDraftInput, 'cc' | 'bcc' | 'subject' | 'body' | 'attachments'>): boolean {
  return Boolean(d.subject?.trim() || d.body?.trim() || d.cc?.trim() || d.bcc?.trim() || d.attachments?.length);
}

/**
 * Guarda (o reemplaza) el borrador. Uno vacío borra el que hubiera y devuelve null: no quedan borradores en blanco.
 * Quien llama ya revisó que la persona ve el registro.
 */
export async function saveEmailDraft(workspaceId: string, personId: string, input: EmailDraftInput, now: Date = new Date()): Promise<EmailDraftView | null> {
  if (!draftHasContent(input)) {
    await deleteEmailDraft(workspaceId, personId, input.recordType, input.recordId);
    return null;
  }
  const ts = dbNow(now);
  await getDb()
    .prepare(
      `INSERT INTO crm_email_drafts (id, user_id, sender_id, record_type, record_id, to_emails, cc_emails, bcc_emails, subject, body, thread_id, attachments, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, sender_id, record_type, record_id) DO UPDATE SET
         to_emails = excluded.to_emails, cc_emails = excluded.cc_emails, bcc_emails = excluded.bcc_emails, subject = excluded.subject,
         body = excluded.body, thread_id = excluded.thread_id, attachments = excluded.attachments, updated_at = excluded.updated_at`,
    )
    .run(
      crypto.randomUUID(),
      workspaceId,
      personId,
      input.recordType,
      input.recordId,
      input.to ?? '',
      input.cc ?? '',
      input.bcc ?? '',
      input.subject ?? '',
      // Sin HTML crudo ni links peligrosos, igual que al mandar.
      sanitizeNoteMarkdown(input.body ?? '', 20_000),
      input.threadId || null,
      input.attachments?.length ? JSON.stringify([...new Set(input.attachments)]) : '',
      ts,
      ts,
    );
  return getEmailDraft(workspaceId, personId, input.recordType, input.recordId);
}

/** Borra el borrador (al descartarlo, y al mandar o programar el email). Devuelve si había uno. */
export async function deleteEmailDraft(workspaceId: string, personId: string, recordType: DraftRecordType, recordId: string): Promise<boolean> {
  const res = await getDb().prepare(`DELETE FROM crm_email_drafts WHERE ${WHERE}`).run(workspaceId, personId, recordType, recordId);
  return Number(res.changes ?? 0) > 0;
}
