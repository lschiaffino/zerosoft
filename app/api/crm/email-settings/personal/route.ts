import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { personalNeverLogSchema } from '@/lib/crm-email-schema';
import { getPersonalNeverLog, NEVER_LOG_MAX, normalizeNeverLog, setPersonalNeverLog } from '@/lib/crm-email-never-log';
import { invalidBody, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Tu lista "Nunca registrar" en este workspace: se suma a la del workspace para tus emails (Gmail, Outlook, extensión, BCC). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json({ neverLog: await getPersonalNeverLog(user.id, realUserId(user)) });
}

/** Reemplaza tu lista "Nunca registrar". Es de cada persona: cualquier miembro edita la suya y ninguna otra. */
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = personalNeverLogSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const { entries, invalid } = normalizeNeverLog(parsed.data.neverLog);
  if (invalid.length) return NextResponse.json({ error: 'invalid_entries', invalid: invalid.slice(0, 20) }, { status: 400 });
  if (entries.length > NEVER_LOG_MAX) return NextResponse.json({ error: 'too_many', max: NEVER_LOG_MAX }, { status: 400 });
  await setPersonalNeverLog(user.id, realUserId(user), entries);
  return NextResponse.json({ neverLog: entries });
}
