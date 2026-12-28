/**
 * Inbox: reenviar un correo (Gmail y Outlook), como en Superhuman o Gmail. Sale como un correo nuevo desde la cuenta
 * del hilo: una nota propia arriba, el bloque "Forwarded message" con De, Fecha, Asunto, Para y Cc del original, el
 * texto del original y sus adjuntos (bajados del proveedor, salvo que se pida sin ellos), más los archivos que se
 * sumen. Asunto "Fwd: ..." si no se cambia. Si el original tiene HTML guardado, sale con su formato y sus imágenes
 * (las cid:, pedidas al proveedor y mandadas adentro con un Content-ID nuevo); si no, como texto. Server-only.
 */
import { getAccount, getMessageRow, getThreadRow, type ThreadRow } from './core';
import { emailProvider, type EmailProvider, type EmailSendOpts, type QuotedEmail } from './email-provider';
import { EMAIL_SEND_MAX_BYTES } from './attachments-shared';
import type { EmailUpload, OutFile } from './gmail';
import type { AccountRow } from './core';

type OriginalRow = Awaited<ReturnType<typeof getMessageRow>>;
import { InboxError } from './types';
import { forwardHtml, forwardSubject, forwardText, type ForwardSource } from './forward-text';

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
  // El original con su HTML (si lo tenemos guardado) y sus imágenes de adentro.
  const quoted = await quotedOriginal(owner, account, provider, msg, src);
  // Los adjuntos del original, bajados de Gmail o de Outlook. Entran en el tope de un correo (10 archivos, 17 MB)
  // junto con los que se suman y las imágenes del original: si no entran, attachments_too_large y se puede reenviar
  // sin ellos. Una imagen que ya va dentro del HTML no se repite como adjunto.
  const { emailAttachmentOf } = await import('./gmail');
  const files: OutFile[] = [];
  if (input.includeAttachments !== false && msg.external_id) {
    let total = quoted?.email.inline.reduce((n, i) => n + i.data.length, 0) ?? 0;
    for (let i = 0; ; i++) {
      const ref = emailAttachmentOf(msg.meta, i);
      if (!ref) break;
      if (quoted?.parts.has(ref.part)) continue;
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
  // Con el HTML: la nota va como texto propio y el original aparte (lib/inbox/email-format.ts emailPartsQuoted).
  const text = quoted ? input.note : forwardText(input.note, src);
  return provider.compose(account, {
    to: input.to,
    cc: input.cc ?? '',
    bcc: input.bcc ?? '',
    subject: input.subject?.trim() ? input.subject.trim().slice(0, 300) : forwardSubject(msg.subject ?? ''),
    text,
    uploads: input.uploads ?? [],
    files,
    ...(quoted ? { quoted: quoted.email } : {}),
    ...(typeof input.receipts === 'boolean' ? { receipts: input.receipts } : {}),
  });
}

/** Hasta este tamaño una imagen del original va adentro del reenvío (Graph acepta hasta 3 MB en el mismo pedido). */
const FORWARD_INLINE_IMAGE_MAX = 3 * 1024 * 1024 - 64 * 1024;

/**
 * El original para citar con su formato: su HTML guardado, limpio (lib/inbox/email-html.ts forwardableHtml), con el
 * bloque "Forwarded message" arriba, y sus imágenes (cid:) bajadas del proveedor con un Content-ID nuevo. Sin HTML
 * guardado, null (se reenvía como texto). `parts`: las partes del original que ya van adentro (no se repiten como
 * adjunto). La imagen que no se puede bajar, no es imagen o es muy grande queda sin src (se ve su texto alternativo).
 */
async function quotedOriginal(owner: string, account: AccountRow, provider: EmailProvider, msg: OriginalRow, src: ForwardSource): Promise<{ email: QuotedEmail; parts: Set<string> } | null> {
  const { cidKey, cidsIn, forwardableHtml, getEmailHtml, imageTypeOf } = await import('./email-html');
  const html = await getEmailHtml(owner, msg.id);
  if (!html?.trim()) return null;
  const { emailCidRefsOf } = await import('./gmail');
  const cids = cidsIn(html);
  const refs = emailCidRefsOf(msg.meta);
  const wanted = cids.flatMap((cid) => {
    const ref = refs.find((r) => r.cid && cidKey(r.cid) === cid);
    return ref && (!ref.size || ref.size <= FORWARD_INLINE_IMAGE_MAX) ? [{ cid, ref }] : [];
  });
  const bytes = wanted.length && msg.external_id ? await provider.inlineImages(account, msg.external_id, wanted.map((w) => w.ref)).catch(() => new Map<string, Buffer>()) : new Map<string, Buffer>();
  const map = new Map<string, string>();
  const parts = new Set<string>();
  const inline: QuotedEmail['inline'] = [];
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  for (const { cid, ref } of wanted) {
    const data = bytes.get(ref.part);
    const type = data ? imageTypeOf(data) : null;
    if (!data || !type || data.length > FORWARD_INLINE_IMAGE_MAX) continue;
    const next = `fwd${inline.length + 1}.${stamp}@zerosoft`;
    map.set(cid, next);
    parts.add(ref.part);
    inline.push({ cid: next, filename: ref.name.slice(0, 200) || 'image', mimetype: type, data });
  }
  return { email: { text: forwardText('', src), html: forwardHtml(src, forwardableHtml(html, map)), inline }, parts };
}
