import { requireApiUser } from '@/lib/api-auth';
import { groupsMessageMediaV1 } from '@/lib/groups-v1-more';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/groups/messages/:id/media : el archivo (foto, audio, video, documento) de un mensaje. */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await requireApiUser(req, 'groups:read');
  if ('res' in auth) return auth.res;
  return groupsMessageMediaV1(req, auth, (await ctx.params).id);
}
