import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { scheduledEmailPatchSchema } from '@/lib/crm-workflows-schema';
import { cancelScheduledEmail, listScheduledEmails, rescheduleEmail, scheduledRecordExists, sendScheduledNow } from '@/lib/crm-email-scheduled';
import { crmError, guardEmailRecord, invalidBody, limitAction, notFound, unauthorized } from '@/lib/crm-http';
import { sessionScope } from '@/lib/crm-visibility';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const recordQuery = z.object({
  recordType: z.enum(['contact', 'company', 'deal', 'ticket']),
  recordId: z.string().trim().min(1).max(100),
});
const idQuery = z.string().trim().min(1).max(100);

/**
 * GET ?recordType=&recordId=: los emails programados (y los que no salieron) de quien mira en ese registro. Cada
 * email programado es de quien lo programó: nadie más lo ve ni lo toca.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = recordQuery.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return invalidBody(parsed.error);
  const hidden = await guardEmailRecord(user.id, parsed.data.recordType, parsed.data.recordId, (await sessionScope(user)) ?? undefined);
  if (hidden) return hidden;
  if (!(await scheduledRecordExists(user.id, parsed.data.recordType, parsed.data.recordId))) return notFound();
  const scheduled = await listScheduledEmails(user.id, realUserId(user), parsed.data.recordType, parsed.data.recordId);
  return NextResponse.json({ scheduled });
}

/** PATCH { id, sendAt } cambia la hora (o vuelve a programar uno que falló); PATCH { id, sendNow: true } lo manda ya. */
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const body: unknown = await req.json().catch(() => null);
  const parsed = scheduledEmailPatchSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  const { id, sendAt } = parsed.data;
  const senderId = realUserId(user);

  if (!sendAt) {
    const limited = await limitAction(senderId, 'email', 60, 3600);
    if (limited) return limited;
    const sent = await sendScheduledNow(user.id, senderId, id);
    if (!sent.ok) {
      if (sent.error === 'not_found') return notFound();
      return crmError(sent.error === 'already_sending' ? 409 : 400, sent.error);
    }
    return NextResponse.json({ sent: true, emailId: sent.emailId });
  }
  const res = await rescheduleEmail(user.id, senderId, id, sendAt);
  if (!res.ok) {
    if (res.error === 'not_found') return notFound();
    return crmError(res.error === 'already_sending' ? 409 : 400, res.error);
  }
  return NextResponse.json({ scheduled: res.scheduled });
}

/** DELETE ?id=: cancela uno programado o descarta uno que no salió. */
export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const id = idQuery.safeParse(req.nextUrl.searchParams.get('id') ?? '');
  if (!id.success) return invalidBody(id.error);
  const res = await cancelScheduledEmail(user.id, realUserId(user), id.data);
  if (res === 'not_found') return notFound();
  if (res === 'already_sending') return crmError(409, res);
  return NextResponse.json({ ok: true });
}
