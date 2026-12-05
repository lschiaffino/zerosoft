import { NextResponse } from 'next/server';
import { planningContext } from '@/lib/track-planning-http';
import { trackError, unauthorized } from '@/lib/track-http';
import { limitWrites } from '@/lib/write-limit';
import { parseUpdatesFrequency, pulseDefault, setPulseDefault, workspaceKey } from '@/lib/track-updates-email';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'private, no-store' };

/**
 * La frecuencia por defecto del resumen de updates (Pulse) del workspace activo: la ve cualquiera que tenga Track
 * ahí; la cambia un admin. Vale para quien no eligió la suya en Ajustes › Avisos.
 */
export async function GET() {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  return NextResponse.json({ frequency: await pulseDefault(workspaceKey(ctx.scope)), admin: ctx.admin }, { headers: NO_STORE });
}

/** { frequency: 'off' | 'daily' | 'weekly' }. Solo admins. */
export async function PUT(req: Request) {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  if (!ctx.admin) return trackError(403, 'forbidden');
  const limited = await limitWrites('settings', ctx.actorId);
  if (limited) return limited;
  const b = (await req.json().catch(() => null)) as { frequency?: unknown } | null;
  const frequency = parseUpdatesFrequency(b?.frequency);
  if (!frequency) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  await setPulseDefault(ctx.scope, frequency, ctx.actorId);
  return NextResponse.json({ frequency, admin: true }, { headers: NO_STORE });
}
