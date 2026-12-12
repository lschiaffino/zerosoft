import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { getEmailSettings, setEmailSettings } from '@/lib/crm-email';
import { emailSettingsSchema } from '@/lib/crm-email-schema';
import { getNeverLog, NEVER_LOG_MAX, normalizeNeverLog, setNeverLog } from '@/lib/crm-email-never-log';
import { forbidden, invalidBody, unauthorized } from '@/lib/crm-http';
import { getBccDeal, getBccUnknown, setBccDeal, setBccUnknown } from '@/lib/crm-bcc';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function settings(userId: string) {
  return { ...(await getEmailSettings(userId)), neverLog: await getNeverLog(userId), bccUnknown: await getBccUnknown(userId), bccDeal: await getBccDeal(userId) };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json(await settings(user.id));
}

/** Tracking de aperturas/clicks, lista "Nunca registrar", desconocidos y negocio de la dirección BCC (solo admins). */
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const body: unknown = await req.json().catch(() => null);
  const parsed = emailSettingsSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  if (parsed.data.neverLog !== undefined) {
    const { entries, invalid } = normalizeNeverLog(parsed.data.neverLog);
    if (invalid.length) return NextResponse.json({ error: 'invalid_entries', invalid: invalid.slice(0, 20) }, { status: 400 });
    if (entries.length > NEVER_LOG_MAX) return NextResponse.json({ error: 'too_many', max: NEVER_LOG_MAX }, { status: 400 });
    await setNeverLog(user.id, entries);
  }
  if (parsed.data.bccUnknown !== undefined) await setBccUnknown(user.id, parsed.data.bccUnknown);
  if (parsed.data.bccDeal !== undefined) await setBccDeal(user.id, parsed.data.bccDeal);
  if (parsed.data.trackingEnabled !== undefined) await setEmailSettings(user.id, { trackingEnabled: parsed.data.trackingEnabled });
  return NextResponse.json(await settings(user.id));
}
