/**
 * Inbox: reenviar un correo (Gmail y Outlook), como en Superhuman o Gmail. Sale como un correo nuevo desde la cuenta
 * del hilo: una nota propia arriba, el bloque "Forwarded message" con De, Fecha, Asunto, Para y Cc del original, el
 * texto del original y sus adjuntos (bajados del proveedor, salvo que se pida sin ellos), más los archivos que se
 * sumen. Asunto "Fwd: ..." si no se cambia. El original va como texto (su HTML no se reenvía). Server-only.
 */
import { getAccount, getMessageRow, getThreadRow, type ThreadRow } from './core';
import { emailProvider, type EmailSendOpts } from './email-provider';
import { EMAIL_SEND_MAX_BYTES } from './attachments-shared';
import type { EmailUpload, OutFile } from './gmail';
import { InboxError } from './types';
import { forwardSubject, forwardText } from './forward-text';

export { forwardSubject, forwardText, type ForwardSource } from './forward-text';

export interface ForwardInput extends EmailSendOpts {
  to: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  /** La nota propia, arriba del original. */
  note: string;
  /** false: sin los adjuntos del original. */
  includeAttachments?: boolean;
  /** Archivos que se suman (subidos como los de una respuesta). */
  uploads?: EmailUpload[];
}

/** Reenvía el correo `messageId` de la dueña. Devuelve el hilo nuevo. */
export async function forwardEmail(owner: string, messageId: string, input: ForwardInput): Promise<ThreadRow> {
  const msg = await getMessageRow(owner, messageId);
  const thread = await getThreadRow(owner, msg.thread_id);
  if (thread.channel !== 'gmail') throw new InboxError('invalid_input', 400);
  const account = await getAccount(owner, thread.account_id);
  if (account.status !== 'connected') throw new InboxError('not_connected', 409);
  const provider = emailProvider(account);
  // Los adjuntos del original, bajados de Gmail o de Outlook. Entran en el tope de un correo (10 archivos, 17 MB)
  // junto con los que se suman: si no entran, attachments_too_large y se puede reenviar sin ellos.
  const { emailAttachmentOf } = await import('./gmail');
  const files: OutFile[] = [];
  if (input.includeAttachments !== false && msg.external_id) {
    let total = 0;
    for (let i = 0; ; i++) {
      const ref = emailAttachmentOf(msg.meta, i);
      if (!ref) break;
      if (files.length >= 10) throw new InboxError('forward_attachments_too_many', 413);
      if (ref.size) total += ref.size;
      if (total > EMAIL_SEND_MAX_BYTES) throw new InboxError('attachments_too_large', 413);
      let data: Buffer;
      try {
        data = await provider.attachmentBytes(account, msg.external_id, ref);
      } catch {
        throw new InboxError('forward_attachment_failed', 502);
      }
      if (!ref.size) total += data.length;
      files.push({ filename: ref.name.slice(0, 200) || 'file', mimetype: ref.type || 'application/octet-stream', data });
    }
    if (total > EMAIL_SEND_MAX_BYTES) throw new InboxError('attachments_too_large', 413);
  }
  const text = forwardText(input.note, {
    senderName: msg.sender_name ?? '',
    senderHandle: msg.sender_handle ?? '',
    fromMe: !!msg.from_me,
    own: account.address,
    sentAt: msg.sent_at,
    subject: msg.subject ?? '',
    emailTo: msg.email_to ?? '',
    emailCc: msg.email_cc ?? '',
    body: msg.body ?? '',
  });
  return provider.compose(account, {
    to: input.to,
    cc: input.cc ?? '',
    bcc: input.bcc ?? '',
    subject: input.subject?.trim() ? input.subject.trim().slice(0, 300) : forwardSubject(msg.subject ?? ''),
    text,
    uploads: input.uploads ?? [],
    files,
    ...(typeof input.receipts === 'boolean' ? { receipts: input.receipts } : {}),
  });
}
