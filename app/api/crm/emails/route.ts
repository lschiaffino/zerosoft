import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId, type SessionUser } from '@/lib/session';
import { emailRecordCheck, sendCrmEmailAndSave } from '@/lib/crm-workflows';
import { sendCrmEmailSchema, type SendCrmEmailPayload } from '@/lib/crm-workflows-schema';
import { sendCrmEmail, threadReplyInfo } from '@/lib/crm-email';
import { resolveRecipients } from '@/lib/crm-email-recipients';
import { scheduleCrmEmail } from '@/lib/crm-email-scheduled';
import { guardRecord, invalidBody, unauthorized, limitAction } from '@/lib/crm-http';
import { canSeeOwner, sessionScope, type OwnerScope } from '@/lib/crm-visibility';
import { getTicket } from '@/lib/crm-tickets';
import { ticketEmailContact } from '@/lib/crm-ticket-contacts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Envía un email desde el timeline: como el usuario vía su Gmail (si lo
 * conectó con permiso de envío) o, si no, con el envío del sistema.
 * Con threadId responde dentro de ese thread. Con sendAt (instante ISO) no
 * sale ahora: queda programado y lo manda el cron a esa hora
 * (lib/crm-email-scheduled.ts); responde 201 con { scheduled }.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const limited = await limitAction(realUserId(user), 'email', 60, 3600);
  if (limited) return limited;

  const body: unknown = await req.json().catch(() => null);
  const parsed = sendCrmEmailSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  // El registro y el thread tienen que verse (no se manda ni se registra nada en uno que la persona no ve).
  const scope = await sessionScope(user);
  if (parsed.data.recordType === 'ticket') return sendFromTicket(user, scope, { ...parsed.data, recordType: 'ticket' });
  const hidden = await guardRecord(user.id, parsed.data.recordType, parsed.data.recordId, scope);
  if (hidden) return hidden;
  const reply = parsed.data.threadId ? await threadReplyInfo(user.id, parsed.data.threadId, scope ?? undefined, realUserId(user)) : null;
  if (parsed.data.threadId && !reply) return NextResponse.json({ error: 'not_found' }, { status: 404 });

  const { sendAt, ...rest } = parsed.data;
  const input = { ...rest, recordType: parsed.data.recordType };
  const senderId = realUserId(user);
  const fromEmail = user.actingUser?.email ?? user.email;

  if (sendAt) {
    // Programado: lo que haría fallar el envío se avisa ahora, no a la hora de mandar.
    const who = resolveRecipients({ to: input.to, cc: input.cc, bcc: input.bcc });
    if (!who.ok) return NextResponse.json({ error: who.error }, { status: 400 });
    const check = await emailRecordCheck(user.id, senderId, input.recordType, input.recordId);
    if (check === 'not_found') return NextResponse.json({ error: 'not_found' }, { status: 404 });
    if (check !== 'ok') return NextResponse.json({ error: check }, { status: 400 });
    // Los adjuntos tienen que ser archivos de ese registro; los bytes se leen a la hora de mandar.
    let attachmentIds: string[] = [];
    if (input.attachments?.length) {
      const { checkEmailAttachments } = await import('@/lib/crm-email-attachments');
      const files = await checkEmailAttachments(user.id, { type: input.recordType, id: input.recordId }, input.attachments);
      if (!files.ok) return NextResponse.json({ error: files.error }, { status: 400 });
      attachmentIds = files.ids;
    }
    const scheduled = await scheduleCrmEmail(user.id, {
      senderId,
      fromEmail,
      recordType: input.recordType,
      recordId: input.recordId,
      to: who.to.join(', '),
      cc: who.cc.join(', '),
      bcc: who.bcc.join(', '),
      subject: input.subject,
      body: input.body,
      bodyFormat: input.bodyFormat,
      signature: input.signature === true,
      tracking: input.tracking,
      threadId: reply?.threadId ?? null,
      attachments: attachmentIds,
      sendAt,
    });
    if (!scheduled.ok) return NextResponse.json({ error: scheduled.error }, { status: 400 });
    return NextResponse.json({ scheduled: scheduled.scheduled }, { status: 201 });
  }

  const result = await sendCrmEmailAndSave(user.id, {
    ...input,
    fromEmail,
    senderId,
    threadId: reply?.threadId ?? null,
    inReplyTo: reply?.inReplyTo || null,
  });

  if (!result.ok) {
    if (result.error === 'not_found') return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return NextResponse.json({ error: result.error ?? 'send_failed' }, { status: 400 });
  }
  return NextResponse.json(result, { status: 201 });
}

/**
 * Email desde un ticket (como el de la ficha de un ticket en HubSpot): va a uno de los contactos del ticket y la
 * actividad queda en el timeline del ticket y en el del contacto. El ticket tiene que verse. Por ahora sin adjuntos
 * ni enviar más tarde (el ticket no tiene tarjeta de archivos ni lista de programados).
 */
async function sendFromTicket(user: SessionUser, scope: OwnerScope, data: SendCrmEmailPayload & { recordType: 'ticket' }) {
  const ticket = await getTicket(user.id, data.recordId, scope);
  if (!ticket || !canSeeOwner(scope, ticket.owner_id, user.id)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (data.sendAt || data.attachments?.length) return NextResponse.json({ error: 'ticket_email_unsupported' }, { status: 400 });
  const who = resolveRecipients({ to: data.to, cc: data.cc, bcc: data.bcc });
  if (!who.ok) return NextResponse.json({ error: who.error }, { status: 400 });
  const senderId = realUserId(user);
  const reply = data.threadId ? await threadReplyInfo(user.id, data.threadId, scope ?? undefined, senderId) : null;
  if (data.threadId && !reply) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const contactId = await ticketEmailContact(user.id, ticket.id, data.to, scope ?? undefined);
  if (!contactId) return NextResponse.json({ error: 'missing_contact' }, { status: 400 });
  const res = await sendCrmEmail(user.id, {
    senderId,
    senderEmail: user.actingUser?.email ?? user.email,
    contactId,
    ticketId: ticket.id,
    to: who.to.join(', '),
    cc: who.cc.join(', ') || null,
    bcc: who.bcc.join(', ') || null,
    signature: data.signature === true,
    subject: data.subject,
    body: data.body,
    bodyFormat: data.bodyFormat === 'md' ? 'md' : 'text',
    tracking: data.tracking,
    threadId: reply?.threadId ?? null,
    inReplyTo: reply?.inReplyTo || null,
  });
  if (!res.ok) return NextResponse.json({ error: res.error ?? 'send_failed' }, { status: 400 });
  return NextResponse.json({ ok: true, email: res.email, via: res.via }, { status: 201 });
}
