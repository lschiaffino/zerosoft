import { NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { delegatedIdentity } from '@/lib/mcp/identity';
import { limitWrites } from '@/lib/write-limit';
import { briefCardOn, briefEmailOn, setBriefCard, setBriefEmail } from '@/lib/daily-brief';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'private, no-store' };

/** El email del resumen del día (Ajustes › Avisos): de la persona real, en cualquier workspace. Nunca con un token delegado. */
async function person(): Promise<string | NextResponse> {
  if (delegatedIdentity()) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  return realUserId(user);
}

export async function GET() {
  const me = await person();
  if (me instanceof NextResponse) return me;
  const [email, card] = await Promise.all([briefEmailOn(me), briefCardOn(me)]);
  return NextResponse.json({ email, card }, { headers: NO_STORE });
}

/**
 * { email?: boolean, card?: boolean, timeZone?: string }: el email de la mañana (con la zona del navegador: sale a su
 * mañana) y la tarjeta "Hoy" arriba de Lines e Inbox. Al menos uno de los dos.
 */
export async function PATCH(req: Request) {
  const me = await person();
  if (me instanceof NextResponse) return me;
  const limited = await limitWrites('settings', me);
  if (limited) return limited;
  const b = ((await req.json().catch(() => null)) ?? {}) as { email?: unknown; card?: unknown; timeZone?: unknown };
  const flag = (v: unknown) => v === undefined || typeof v === 'boolean';
  if ((b.email === undefined && b.card === undefined) || !flag(b.email) || !flag(b.card)) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  if (typeof b.email === 'boolean') await setBriefEmail(me, b.email, typeof b.timeZone === 'string' ? b.timeZone : '');
  if (typeof b.card === 'boolean') await setBriefCard(me, b.card);
  const [savedEmail, savedCard] = await Promise.all([briefEmailOn(me), briefCardOn(me)]);
  return NextResponse.json({ email: savedEmail, card: savedCard }, { headers: NO_STORE });
}
