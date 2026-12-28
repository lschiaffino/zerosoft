import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db';
import { unsubscribeUpdatesEmail } from '@/lib/track-updates-email';
import { parseUpdatesUnsubscribeToken } from '@/lib/track-updates-email-unsub';
import { limitByIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Baja del resumen de updates de Track con el token firmado del email (sin sesión;
 * lib/track-updates-email-unsub.ts). Es un POST: abrir el link (la página de confirmación) no cambia nada. El clic
 * único de los clientes de correo (List-Unsubscribe-Post, RFC 8058) trae el token en la URL; la página lo manda en
 * el cuerpo. Solo apaga este email: si el resumen también llega a la bandeja de Track, ahí sigue.
 */
export async function POST(req: NextRequest) {
  let token: unknown = req.nextUrl.searchParams.get('t');
  if (!token) {
    const parsed = z.object({ token: z.string().max(400) }).safeParse(await req.json().catch(() => null));
    token = parsed.success ? parsed.data.token : null;
  }
  // Solo cuentan los intentos con un token que no sirve (los clics únicos llegan de servidores de correo compartidos).
  const invalid = async () => (await limitByIp(req, 'track-updates-unsub', 30, 600)) ?? NextResponse.json({ error: 'invalid_token' }, { status: 400 });
  const parsed = parseUpdatesUnsubscribeToken(token);
  if (!parsed) return invalid();
  const user = await getDb().prepare('SELECT id FROM users WHERE id = ?').get(parsed.userId);
  if (!user) return invalid();
  await unsubscribeUpdatesEmail(parsed.userId);
  return NextResponse.json({ ok: true });
}
