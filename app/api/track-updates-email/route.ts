import { NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { delegatedIdentity } from '@/lib/mcp/identity';
import { limitWrites } from '@/lib/write-limit';
import { parseUpdatesFrequency, setUpdatesEmail, updatesEmailFrequency } from '@/lib/track-updates-email';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'private, no-store' };

/** El resumen de updates de Track por email (Ajustes › Avisos): de la persona real. Nunca con un token delegado. */
async function person(): Promise<string | NextResponse> {
  if (delegatedIdentity()) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  return realUserId(user);
}

export async function GET() {
  const me = await person();
  if (me instanceof NextResponse) return me;
  return NextResponse.json({ frequency: await updatesEmailFrequency(me) }, { headers: NO_STORE });
}

/** { frequency: 'off' | 'daily' | 'weekly', timeZone?: string } (la zona del navegador: sale a su mañana). */
export async function PATCH(req: Request) {
  const me = await person();
  if (me instanceof NextResponse) return me;
  const limited = await limitWrites('settings', me);
  if (limited) return limited;
  const b = (await req.json().catch(() => null)) as { frequency?: unknown; timeZone?: unknown } | null;
  const frequency = parseUpdatesFrequency(b?.frequency);
  if (!frequency) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  await setUpdatesEmail(me, frequency, typeof b?.timeZone === 'string' ? b.timeZone : '');
  return NextResponse.json({ frequency }, { headers: NO_STORE });
}
