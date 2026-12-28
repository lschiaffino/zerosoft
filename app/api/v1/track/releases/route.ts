import { apiListReleases, apiReleaseListSchema, parseOrThrow } from '@/lib/track-api-ops';
import { queryObject, trackApiRoute } from '@/lib/track-api-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Releases de los teams que ve la key (?teamId= uno, ?status= uno de los estados). */
export async function GET(req: Request) {
  return trackApiRoute(req, 'track:read', (ctx) => apiListReleases(ctx, parseOrThrow(apiReleaseListSchema, queryObject(req))));
}
