import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { applyUnsubscribe, parseUnsubscribeToken } from '@/lib/lifecycle/prefs';
import { limitByIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Baja de los emails de ciclo de vida con el token del link (sin sesión).
 * Es un POST: abrir el link (GET de la página) no cambia nada. El one-click
 * de los clientes de correo (List-Unsubscribe-Post, RFC 8058) trae el token
 * en la URL; la página de confirmación lo manda en el cuerpo.
 */
export async function POST(req: NextRequest) {
  let token: unknown = req.nextUrl.searchParams.get('t');
  if (!token) {
    const parsed = z.object({ token: z.string().max(400) }).safeParse(await req.json().catch(() => null));
    token = parsed.success ? parsed.data.token : null;
  }
  // El límite por IP cuenta solo los intentos que no sirven: los clics únicos de los correos llegan desde
  // servidores compartidos y uno válido se puede repetir sin daño.
  const invalid = async () => (await limitByIp(req, 'lifecycle-unsub', 30, 600)) ?? NextResponse.json({ error: 'invalid_token' }, { status: 400 });
  const parsed = parseUnsubscribeToken(token);
  if (!parsed) return invalid();
  const prefs = await applyUnsubscribe(parsed.userId, parsed.scope);
  if (!prefs) return invalid();
  return NextResponse.json({ ok: true, scope: parsed.scope });
}
