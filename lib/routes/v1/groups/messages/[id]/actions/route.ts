import { requireApiUser } from '@/lib/api-auth';
import { groupsMessageActionV1 } from '@/lib/groups-v1-more';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/groups/messages/:id/actions { action, ... } : react (emoji; vacío la saca), edit (body), star, unstar,
 * pin (duration?), unpin, hide, unhide, forward (chatIds), vote (options), rsvp (response) o event_edit.
 */
export async function POST(req: Request, ctx: Ctx) {
  const auth = await requireApiUser(req, 'groups:write');
  if ('res' in auth) return auth.res;
  return groupsMessageActionV1(req, auth, (await ctx.params).id);
}
