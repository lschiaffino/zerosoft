import { apiReleaseSyncSchema, apiSyncRelease, parseOrThrow } from '@/lib/track-api-ops';
import { jsonBody, trackApiRoute } from '@/lib/track-api-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Un deploy desde el CI: busca o crea el release por versión (o toma el
 * abierto del team), suma los issues nombrados o mencionados en los commits y,
 * con status released, lo publica y pasa lo sin terminar al próximo.
 */
export async function POST(req: Request) {
  return trackApiRoute(req, 'track:write', async (ctx) => apiSyncRelease(ctx, parseOrThrow(apiReleaseSyncSchema, await jsonBody(req))));
}
