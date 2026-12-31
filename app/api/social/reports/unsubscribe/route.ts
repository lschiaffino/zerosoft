import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { unsubscribeFromReport } from '@/lib/social-reports';
import { limitByIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Baja de un reporte de Social con el token firmado del email (sin sesión;
 * lib/social-report-unsub.ts). Es un POST: abrir el link (la página de confirmación) no cambia nada. El clic único
 * de los clientes de correo (List-Unsubscribe-Post, RFC 8058) trae el token en la URL; la página lo manda en el
 * cuerpo. Solo saca a esa persona de ese envío.
 */
export async function POST(req: NextRequest) {
  let token: unknown = req.nextUrl.searchParams.get('t');
  if (!token) {
    const parsed = z.object({ token: z.string().max(600) }).safeParse(await req.json().catch(() => null));
    token = parsed.success ? parsed.data.token : null;
  }
  if (await unsubscribeFromReport(token)) return NextResponse.json({ ok: true });
  // Solo cuentan los intentos con un token que no sirve (los clics únicos llegan de servidores de correo compartidos).
  return (await limitByIp(req, 'social-report-unsub', 30, 600)) ?? NextResponse.json({ error: 'invalid_token' }, { status: 400 });
}
