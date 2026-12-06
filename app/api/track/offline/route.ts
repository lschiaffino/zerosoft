import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { unauthorized } from '@/lib/track-http';
import { OFFLINE_SIZES, type OfflineSize } from '@/lib/offline-prefs';
import { trackOfflineBudget, trackOfflineManifest } from '@/lib/track-offline';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Lo que hay que guardar para tener Track entero en este dispositivo
 * (?size=light|normal|max, el tamaño elegido en Ajustes › Sin conexión):
 * rutas sin locale, solo de lo que la persona ve.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const raw = req.nextUrl.searchParams.get('size') ?? 'normal';
  const size: OfflineSize = (OFFLINE_SIZES as readonly string[]).includes(raw) ? (raw as OfflineSize) : 'normal';
  const manifest = await trackOfflineManifest({ teamId: user.team?.id ?? null, ownerId: user.id, budget: trackOfflineBudget(size) });
  return NextResponse.json(manifest, { headers: { 'cache-control': 'no-store' } });
}
