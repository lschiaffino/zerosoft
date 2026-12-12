/**
 * Inbox: reenviar un correo (Gmail y Outlook), como en Superhuman o Gmail. Sale como un correo nuevo desde la cuenta
 * del hilo: una nota propia arriba, el bloque "Forwarded message" con De, Fecha, Asunto, Para y Cc del original, el
 * texto del original y sus adjuntos (bajados del proveedor, salvo que se pida sin ellos), más los archivos que se
 * sumen. Asunto "Fwd: ..." si no se cambia. El original va con su formato: su HTML limpio (lib/inbox/email-html.ts
 * forwardableHtml) debajo del encabezado, con sus imágenes propias (cid:) en línea, y en texto para quien no lee HTML.
 * Server-only.
 */
import { getAccount, getMessageRow, getThreadRow, type ThreadRow } from './core';
import { emailProvider, type EmailSendOpts } from './email-provider';
import { EMAIL_SEND_MAX_BYTES } from './attachments-shared';
import type { EmailUpload, OutFile } from './gmail';
import type { MimeInlineImage } from '../gmail';
import { InboxError } from './types';
import { forwardBlock, forwardBlockHtml, forwardSubject, forwardText, type ForwardSource } from './forward-text';

export { forwardBlock, forwardBlockHtml, forwardSubject, forwardText, type ForwardSource } from './forward-text';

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
  // El HTML del original (si llegó con formato) y las imágenes propias que usa (cid:): esas van en línea, no como adjunto.
  const { cidKey, cidsIn, forwardableHtml, getEmailHtml, imageTypeOf } = await import('./email-html');
  const original = await getEmailHtml(owner, msg.id);
  const wanted = original ? cidsIn(original) : [];
  const usedInHtml = (cid?: string) => !!cid && wanted.includes(cidKey(cid));
  // Los adjuntos del original, bajados de Gmail o de Outlook. Entran en el tope de un correo (10 archivos, 17 MB)
  // junto con los que se suman: si no entran, attachments_too_large y se puede reenviar sin ellos.
  const { emailAttachmentOf } = await import('./gmail');
  const files: OutFile[] = [];
  if (input.includeAttachments !== false && msg.external_id) {
    let total = 0;
    for (let i = 0; ; i++) {
      const ref = emailAttachmentOf(msg.meta, i);
      if (!ref) break;
      if (usedInHtml(ref.cid)) continue;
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
  const src: ForwardSource = {
    senderName: msg.sender_name ?? '',
    senderHandle: msg.sender_handle ?? '',
    fromMe: !!msg.from_me,
    own: account.address,
    sentAt: msg.sent_at,
    subject: msg.subject ?? '',
    emailTo: msg.email_to ?? '',
    emailCc: msg.email_cc ?? '',
    body: msg.body ?? '',
  };
  // Las imágenes propias del original, en línea con un Content-ID nuevo.
  const images: MimeInlineImage[] = [];
  const cids = new Map<string, string>();
  if (wanted.length && msg.external_id) {
    const { emailCidRefsOf, EMAIL_INLINE_IMAGE_MAX_BYTES } = await import('./gmail');
    const refs = emailCidRefsOf(msg.meta).filter((r) => usedInHtml(r.cid));
    const bytes = refs.length ? await provider.inlineImages(account, msg.external_id, refs).catch(() => new Map<string, Buffer>()) : new Map<string, Buffer>();
    // Entran mientras quede lugar en el correo; la que no entra o no es imagen queda afuera (sin src en el HTML).
    let total = files.reduce((n, f) => n + f.data.length, 0);
    for (const r of refs) {
      const data = bytes.get(r.part);
      const type = data ? imageTypeOf(data) : null;
      if (!data || !type || data.length > EMAIL_INLINE_IMAGE_MAX_BYTES || total + data.length > EMAIL_SEND_MAX_BYTES || cids.has(cidKey(r.cid!))) continue;
      total += data.length;
      // Un Content-ID propio (el del original puede traer caracteres que no van en un encabezado).
      const cid = `fwd${images.length + 1}.zs@zerosoft`;
      cids.set(cidKey(r.cid!), cid);
      images.push({ cid, filename: r.name || 'image', mimetype: type, data });
    }
  }
  const text = forwardText(input.note, src);
  return provider.compose(account, {
    to: input.to,
    cc: input.cc ?? '',
    bcc: input.bcc ?? '',
    subject: input.subject?.trim() ? input.subject.trim().slice(0, 300) : forwardSubject(msg.subject ?? ''),
    text,
    uploads: input.uploads ?? [],
    files,
    forward: { note: input.note, quotedText: forwardBlock(src), quotedHtml: forwardBlockHtml(src, original ? forwardableHtml(original, cids) : ''), images },
    ...(typeof input.receipts === 'boolean' ? { receipts: input.receipts } : {}),
  });
}
