/**
 * Inbox: responder y escribir correos nuevos desde una cuenta de Outlook (Microsoft Graph). Igual que Gmail: el
 * formato liviano y la firma de la cuenta (lib/inbox/email-format.ts), la confirmación de lectura si está prendida
 * (lib/inbox/read-receipts.ts) y hasta 10 adjuntos y 17 MB.
 *
 * En Graph: un borrador (createReply para responder en la conversación, o uno nuevo), los adjuntos (hasta 3 MB en
 * el mismo pedido; los más grandes por sesión de subida, en pedazos) y send. Con ids inmutables, el id del borrador
 * es el del mensaje en Enviados: la próxima sincronización lo reconoce y no lo duplica. Server-only.
 */
import { parseAddressList, type GmailAttachmentRef } from '../gmail';
import { getDb } from '../db';
import { GraphApiError, graphRequest, graphUploadChunk, type GraphMessage } from '../microsoft';
import { addMessage, findThread, upsertThread, type AccountRow, type ThreadRow } from './core';
import { afterInlineSend, composeRecipients, outgoingBody, outgoingFiles, splitAddress, type EmailUpload, type OutFile } from './gmail';
import type { MimeInlineImage } from '../gmail';
import { wantsReceipts, type EmailComposeInput, type EmailSendOpts, type QuotedEmail } from './email-provider';
import { moveToBcc, replyRecipients } from './reply-recipients';
import { outlookAccessToken } from './outlook';
import { InboxError } from './types';

/** Hasta este tamaño un adjunto va en el mismo pedido (Graph acepta hasta 3 MB así; el base64 suma un tercio). */
export const OUTLOOK_INLINE_ATTACHMENT_MAX = 3 * 1024 * 1024 - 64 * 1024;
/** Pedazos de la sesión de subida: múltiplo de 320 KiB, como pide Graph (y por debajo de sus 4 MB por pedido). */
export const OUTLOOK_UPLOAD_CHUNK = 320 * 1024 * 10;


function recipients(to: string): Array<{ emailAddress: { address: string } }> {
  return parseAddressList(to).map((address) => ({ emailAddress: { address } }));
}

async function attach(token: string, draftId: string, f: OutFile): Promise<void> {
  const base = `/me/messages/${encodeURIComponent(draftId)}/attachments`;
  if (f.data.length <= OUTLOOK_INLINE_ATTACHMENT_MAX) {
    await graphRequest(token, base, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ '@odata.type': '#microsoft.graph.fileAttachment', name: f.filename, contentType: f.mimetype, contentBytes: f.data.toString('base64') }),
    });
    return;
  }
  const session = await graphRequest<{ uploadUrl?: string }>(token, `${base}/createUploadSession`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ AttachmentItem: { attachmentType: 'file', name: f.filename, size: f.data.length, contentType: f.mimetype } }),
  });
  if (!session.uploadUrl) throw new GraphApiError(0, 'upload_session_failed');
  for (let start = 0; start < f.data.length; start += OUTLOOK_UPLOAD_CHUNK) {
    await graphUploadChunk(session.uploadUrl, f.data.subarray(start, Math.min(start + OUTLOOK_UPLOAD_CHUNK, f.data.length)), start, f.data.length);
  }
}

/** Una imagen dentro del HTML: adjunto en línea (isInline) con su contentId, que el HTML usa como src="cid:…". */
async function attachInline(token: string, draftId: string, img: MimeInlineImage): Promise<void> {
  await graphRequest(token, `/me/messages/${encodeURIComponent(draftId)}/attachments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ '@odata.type': '#microsoft.graph.fileAttachment', name: img.filename, contentType: img.mimetype, contentBytes: img.data.toString('base64'), isInline: true, contentId: img.cid }),
  });
}

/** Arma el borrador en Graph, le pone los adjuntos y lo manda. Si algo falla, el borrador se borra (mejor esfuerzo). */
async function graphSend(token: string, input: { to: string; cc?: string; bcc?: string; subject: string; body: { contentType: 'HTML' | 'Text'; content: string }; replyToId: string; files: OutFile[]; inline?: MimeInlineImage[] }): Promise<{ id: string; conversationId: string }> {
  const json = (body: unknown) => ({ headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  // Para, Cc y Bcc siempre explícitos (también en una respuesta: createReply solo pone a quien escribió).
  const people = { toRecipients: recipients(input.to), ccRecipients: recipients(input.cc ?? ''), bccRecipients: recipients(input.bcc ?? '') };
  let draft: GraphMessage;
  if (input.replyToId) {
    draft = await graphRequest<GraphMessage>(token, `/me/messages/${encodeURIComponent(input.replyToId)}/createReply`, { method: 'POST', ...json({}) });
    if (draft.id) await graphRequest(token, `/me/messages/${encodeURIComponent(draft.id)}`, { method: 'PATCH', ...json({ body: input.body, ...people }) });
  } else {
    draft = await graphRequest<GraphMessage>(token, '/me/messages', { method: 'POST', ...json({ subject: input.subject, body: input.body, ...people }) });
  }
  if (!draft.id) throw new GraphApiError(0, 'draft_failed');
  try {
    for (const f of input.files) await attach(token, draft.id, f);
    for (const img of input.inline ?? []) await attachInline(token, draft.id, img);
    await graphRequest(token, `/me/messages/${encodeURIComponent(draft.id)}/send`, { method: 'POST' });
  } catch (err) {
    await graphRequest(token, `/me/messages/${encodeURIComponent(draft.id)}`, { method: 'DELETE' }).catch(() => null);
    throw err;
  }
  return { id: draft.id, conversationId: draft.conversationId ?? '' };
}

async function sendOutlook(account: AccountRow, input: { to: string; cc?: string; bcc?: string; subject: string; text: string; replyToId: string; uploads?: EmailUpload[]; files?: OutFile[]; receipts: boolean; quoted?: QuotedEmail; autoReply?: boolean }, thread: ThreadRow | null): Promise<ThreadRow> {
  if (account.status !== 'connected') throw new InboxError('not_connected', 409);
  const files = await outgoingFiles(account.owner_id, input.files, input.uploads);
  const receipts = input.receipts ? await import('./read-receipts') : null;
  const openToken = receipts ? receipts.newOpenToken() : '';
  // Las imágenes pegadas o arrastradas en el texto, o las del original de un reenvío: adjuntos en línea con su
  // contentId (el HTML las usa por cid:).
  const { parts, inline } = await outgoingBody(account.owner_id, input.text, account.signature ?? '', !!receipts, files, input.quoted);
  if (receipts && parts.html) parts.html = receipts.withOpenPixel(parts.html, openToken);
  const token = await outlookAccessToken(account);
  let sent: { id: string; conversationId: string };
  try {
    sent = await graphSend(token, {
      to: input.to,
      cc: input.cc ?? '',
      bcc: input.bcc ?? '',
      subject: input.subject,
      body: parts.html ? { contentType: 'HTML', content: parts.html } : { contentType: 'Text', content: parts.text },
      replyToId: input.replyToId,
      files,
      inline,
    });
  } catch (err) {
    if (err instanceof InboxError) throw err;
    throw new InboxError('send_failed', 502);
  }
  const conversationId = sent.conversationId || thread?.external_id || `outlook-${sent.id}`;
  const t = thread ?? (await findThread(account.id, conversationId)) ?? (await upsertThread(account, { externalId: conversationId, kind: 'email', title: splitAddress(input.to).name, handle: splitAddress(input.to).email }));
  // Los adjuntos con su id en Graph (el del mensaje enviado), así se bajan igual que uno recibido.
  let meta: GmailAttachmentRef[] = [];
  let inlineMeta: GmailAttachmentRef[] = [];
  if (files.length || inline.length) {
    const list = await graphRequest<{ value?: Array<{ id?: string; name?: string; contentType?: string; size?: number; isInline?: boolean; contentId?: string }> }>(
      token,
      `/me/messages/${encodeURIComponent(sent.id)}/attachments?$select=id,name,contentType,size,isInline,contentId`,
    ).catch(() => ({ value: [] }));
    const all = list.value ?? [];
    const plain = all.filter((a) => !a.isInline);
    meta = files.map((f) => {
      const hit = plain.find((a) => a.name === f.filename && Number(a.size) === f.data.length) ?? plain.find((a) => a.name === f.filename);
      return { part: String(hit?.id ?? ''), name: f.filename, type: f.mimetype, size: f.data.length };
    });
    // Las imágenes del HTML, por su contentId: así el hilo las muestra (lib/inbox/email-html.ts).
    inlineMeta = inline.flatMap((img) => {
      const hit = all.find((a) => a.isInline && String(a.contentId ?? '').replace(/^<|>$/g, '').toLowerCase() === img.cid.toLowerCase());
      return hit?.id ? [{ part: String(hit.id), name: img.filename, type: img.mimetype, size: img.data.length, cid: img.cid.toLowerCase() }] : [];
    });
  }
  // ownHtml: guardamos el HTML de este correo mío (con sus imágenes): el hilo lo muestra con formato (lib/inbox/core.ts).
  // También un reenvío con el HTML del original (se ve como lo vio quien lo recibe).
  const ownHtml = inline.length > 0 || !!input.quoted;
  // La copia oculta queda en el mensaje (solo en el nuestro: a los demás no les llega), como en Enviados de Gmail.
  const stored = { ...(meta.length ? { attachments: meta } : {}), ...(inlineMeta.length ? { inline: inlineMeta } : {}), ...(ownHtml ? { ownHtml: true } : {}), ...(input.bcc ? { bcc: input.bcc } : {}), ...(input.autoReply ? { away: true } : {}) };
  await addMessage(t, { externalId: sent.id, fromMe: true, subject: input.subject, body: parts.text, emailTo: input.to, emailCc: input.cc ?? '', status: 'sent', ...(Object.keys(stored).length ? { meta: JSON.stringify(stored) } : {}) });
  await afterInlineSend(account.owner_id, t.id, sent.id, parts.html ?? '', inline, parts.images.map((i) => i.url), !!input.quoted);
  if (receipts && parts.html) {
    const row = (await getDb().prepare('SELECT id FROM inbox_messages WHERE thread_id = ? AND external_id = ?').get(t.id, sent.id)) as { id: string } | undefined;
    if (row) await receipts.rememberOpenToken({ owner: account.owner_id, messageId: row.id, token: openToken, sentAt: new Date().toISOString(), senderIp: await receipts.senderIpHash() }).catch(() => null);
  }
  // Ya salió: la copia subida no se guarda (el archivo queda en Outlook).
  if (input.uploads?.length) {
    const { deleteOwnedUploads } = await import('../uploads');
    await deleteOwnedUploads({ userId: account.owner_id }, input.uploads.map((u) => u.url), { folder: 'inbox' }).catch(() => null);
  }
  return t;
}

/**
 * Responde en la conversación: a todos (quien escribió último, el resto de Para y Cc) o, con `replyAll: false`, solo a
 * quien escribió; si el último fui yo, a los mismos destinatarios (lib/inbox/reply-recipients.ts).
 */
export async function sendOutlookReply(account: AccountRow, thread: ThreadRow, text: string, uploads: EmailUpload[] = [], opts: EmailSendOpts = {}): Promise<string> {
  // Outlook sale siempre desde la dirección de la cuenta (los alias "Enviar como" son de Gmail; lib/inbox/send-as.ts).
  if (opts.from && opts.from.trim().toLowerCase() !== account.address.trim().toLowerCase()) throw new InboxError('invalid_from', 400);
  const last = (await getDb()
    .prepare("SELECT from_me, sender_handle, subject, email_to, email_cc, external_id FROM inbox_messages WHERE thread_id = ? AND external_id IS NOT NULL AND external_id <> '' ORDER BY sent_at DESC LIMIT 1")
    .get(thread.id)) as { from_me: number; sender_handle: string; subject: string; email_to: string; email_cc: string; external_id: string } | undefined;
  // Quien se pasó a copia oculta sale de Para y Cc (lib/inbox/reply-recipients.ts › moveToBcc).
  const rcpt = moveToBcc(replyRecipients(last ? { fromMe: !!last.from_me, senderHandle: last.sender_handle, emailTo: last.email_to, emailCc: last.email_cc ?? '' } : null, account.address, opts.replyAll !== false, thread.handle), opts.toBcc);
  if (!rcpt?.to.length) throw new InboxError('invalid_input', 400);
  const subject = last?.subject ? (/^re:/i.test(last.subject) ? last.subject : `Re: ${last.subject}`) : '';
  await sendOutlook(account, { to: rcpt.to.join(', '), cc: rcpt.cc.join(', '), ...(rcpt.bcc.length ? { bcc: rcpt.bcc.join(', ') } : {}), subject, text, replyToId: last?.external_id ?? '', uploads, receipts: !opts.autoReply && wantsReceipts(account, opts), ...(opts.autoReply ? { autoReply: true } : {}) }, thread);
  return thread.external_id;
}

/** Correo nuevo: crea la conversación con lo que devuelve Graph. */
export async function composeOutlook(account: AccountRow, input: EmailComposeInput): Promise<ThreadRow> {
  const { to, cc, bcc } = composeRecipients(input);
  return sendOutlook(account, { to: to.join(', '), cc: cc.join(', '), bcc: bcc.join(', '), subject: input.subject.slice(0, 300), text: input.text, replyToId: '', uploads: input.uploads ?? [], files: input.files ?? [], receipts: wantsReceipts(account, input), ...(input.quoted ? { quoted: input.quoted } : {}) }, null);
}
