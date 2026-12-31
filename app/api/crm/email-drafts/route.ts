import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { deleteEmailDraft, draftRecordSchema, emailDraftSchema, getEmailDraft, saveEmailDraft } from '@/lib/crm-email-drafts';
import { scheduledRecordExists } from '@/lib/crm-email-scheduled';
import { guardEmailRecord, invalidBody, limitAction, notFound, unauthorized } from '@/lib/crm-http';
import { sessionScope } from '@/lib/crm-visibility';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Borrador de email de quien mira en un registro (contacto, empresa, deal o ticket). Uno por persona y por registro; nadie
 * más lo ve. El registro tiene que verse: si no, 404 como si no existiera.
 *
 * GET ?recordType=&recordId= → { draft } (null si no hay).
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = draftRecordSchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return invalidBody(parsed.error);
  const hidden = await guardEmailRecord(user.id, parsed.data.recordType, parsed.data.recordId, (await sessionScope(user)) ?? undefined);
  if (hidden) return hidden;
  const draft = await getEmailDraft(user.id, realUserId(user), parsed.data.recordType, parsed.data.recordId);
  return NextResponse.json({ draft });
}

/** PUT { recordType, recordId, to?, cc?, bcc?, subject?, body?, threadId?, attachments? } guarda o reemplaza; vacío, lo borra. */
export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const limited = await limitAction(realUserId(user), 'email-draft', 120, 3600);
  if (limited) return limited;
  const body: unknown = await req.json().catch(() => null);
  const parsed = emailDraftSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  const hidden = await guardEmailRecord(user.id, parsed.data.recordType, parsed.data.recordId, (await sessionScope(user)) ?? undefined);
  if (hidden) return hidden;
  // Solo sobre un registro que existe en este workspace (leer y borrar ya están acotados a la persona y su workspace).
  if (!(await scheduledRecordExists(user.id, parsed.data.recordType, parsed.data.recordId))) return notFound();
  const draft = await saveEmailDraft(user.id, realUserId(user), parsed.data);
  return NextResponse.json({ draft });
}

/** DELETE ?recordType=&recordId= descarta el borrador. */
export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = draftRecordSchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return invalidBody(parsed.error);
  const hidden = await guardEmailRecord(user.id, parsed.data.recordType, parsed.data.recordId, (await sessionScope(user)) ?? undefined);
  if (hidden) return hidden;
  await deleteEmailDraft(user.id, realUserId(user), parsed.data.recordType, parsed.data.recordId);
  return NextResponse.json({ ok: true });
}
