import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { emailRecordCheck, sendCrmEmailAndSave } from '@/lib/crm-workflows';
import { sendCrmEmailSchema } from '@/lib/crm-workflows-schema';
import { threadReplyInfo } from '@/lib/crm-email';
import { resolveRecipients } from '@/lib/crm-email-recipients';
import { scheduleCrmEmail } from '@/lib/crm-email-scheduled';
import { guardEmailRecord, invalidBody, unauthorized, limitAction } from '@/lib/crm-http';
import { sessionScope } from '@/lib/crm-visibility';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Envía un email desde el timeline: como el usuario vía su Gmail (si lo
 * conectó con permiso de envío) o, si no, con el envío del sistema.
 * Con threadId responde dentro de ese thread. Con sendAt (instante ISO) no
 * sale ahora: queda programado y lo manda el cron a esa hora
 * (lib/crm-email-scheduled.ts); responde 201 con { scheduled }.
 *
 * Desde un ticket (recordType 'ticket') va a uno de los contactos del ticket y queda en el timeline del ticket y en
 * el del contacto, con lo mismo que las demás fichas: adjuntos (archivos del ticket), enviar más tarde y responder.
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
  const hidden = await guardEmailRecord(user.id, parsed.data.recordType, parsed.data.recordId, scope ?? undefined);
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
    const check = await emailRecordCheck(user.id, senderId, input.recordType, input.recordId, who.to.join(', '));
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
