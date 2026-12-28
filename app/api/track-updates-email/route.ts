import { NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { delegatedIdentity } from '@/lib/mcp/identity';
import { limitWrites } from '@/lib/write-limit';
import { parseUpdatesChoice, setUpdatesEmail, updatesPrefs } from '@/lib/track-updates-email';

/** Lo que eligió la persona (sin decir si ya tenía fila). */
async function prefsOf(userId: string) {
  const { frequency, inbox, email } = await updatesPrefs(userId);
  return { frequency, inbox, email };
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'private, no-store' };

/**
 * El resumen de updates de Track (Ajustes › Avisos): cada cuánto y por dónde (un aviso en la bandeja de Track y/o un
 * email). De la persona real. Nunca con un token delegado.
 */
async function person(): Promise<string | NextResponse> {
  if (delegatedIdentity()) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  return realUserId(user);
}

export async function GET() {
  const me = await person();
  if (me instanceof NextResponse) return me;
  return NextResponse.json(await prefsOf(me), { headers: NO_STORE });
}

/**
 * { frequency: 'default' | 'off' | 'daily' | 'weekly', inbox?: boolean, email?: boolean, timeZone?: string } (la zona del
 * navegador: sale a su mañana). Sin inbox o email, queda lo que tenía.
 */
export async function PATCH(req: Request) {
  const me = await person();
  if (me instanceof NextResponse) return me;
  const limited = await limitWrites('settings', me);
  if (limited) return limited;
  const b = (await req.json().catch(() => null)) as { frequency?: unknown; inbox?: unknown; email?: unknown; timeZone?: unknown } | null;
  const frequency = parseUpdatesChoice(b?.frequency);
  const flag = (v: unknown) => (typeof v === 'boolean' ? v : v === undefined ? undefined : null);
  const inbox = flag(b?.inbox);
  const email = flag(b?.email);
  if (!frequency || inbox === null || email === null) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  await setUpdatesEmail(me, frequency, typeof b?.timeZone === 'string' ? b.timeZone : '', new Date(), { inbox, email });
  return NextResponse.json(await prefsOf(me), { headers: NO_STORE });
}
