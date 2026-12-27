import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { RUM_IDS } from '@/lib/speed/catalog';
import { recordSpeed } from '@/lib/speed/collector';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RUM = new Set(RUM_IDS);
/** Un aviso del navegador trae como mucho esto (lib/speed/client.ts manda de a pocas). */
const MAX_SAMPLES = 40;

/**
 * POST /api/status/speed { d: 'm' | 'd', s: [[metrica, ms], ...] }: tiempos que midió el navegador de quien usa la
 * app (lib/speed/client.ts, una muestra de las sesiones). Solo con sesión. No se guarda nada de quién: se suma en
 * memoria a los histogramas de la instancia (lib/speed/collector.ts), sin escribir en la base en este pedido.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse(null, { status: 401 });
  const body = (await req.json().catch(() => null)) as { d?: unknown; s?: unknown } | null;
  if (!body || !Array.isArray(body.s) || (body.d !== 'm' && body.d !== 'd')) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  const device = body.d === 'm' ? 'mobile' : 'desktop';
  let n = 0;
  for (const s of body.s.slice(0, MAX_SAMPLES)) {
    if (!Array.isArray(s) || typeof s[0] !== 'string' || typeof s[1] !== 'number' || !RUM.has(s[0])) continue;
    if (recordSpeed(s[0], s[1], device)) n++;
  }
  return new NextResponse(null, { status: 204, headers: { 'x-recorded': String(n), 'cache-control': 'no-store' } });
}
