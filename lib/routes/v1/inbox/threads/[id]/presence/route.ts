import { requireApiUser } from '@/lib/api-auth';
import { inboxDelegatedBlock } from '@/lib/inbox/api-v1';
import { inboxPresenceV1 } from '@/lib/inbox/api-v1-more';
import { limitByIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/v1/inbox/threads/:id/presence { state } : "escribiendo…" o "grabando audio…" en un chat de WhatsApp. */
export async function POST(req: Request, ctx: Ctx) {
  const blocked = inboxDelegatedBlock({ personalKeyOk: true });
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:write');
  if ('res' in auth) return auth.res;
  const limited = await limitByIp(req, 'inbox-presence', 120, 60).catch(() => null);
  if (limited) return limited;
  return inboxPresenceV1(req, { owner: auth.personId, ws: auth.user.id }, (await ctx.params).id);
}
