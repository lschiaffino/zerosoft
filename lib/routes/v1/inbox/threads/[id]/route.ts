import { requireApiUser } from '@/lib/api-auth';
import { getInboxThreadV1, inboxDelegatedBlock } from '@/lib/inbox/api-v1';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/inbox/threads/:id?before=&limit= : el chat o hilo con sus mensajes. */
export async function GET(req: Request, ctx: Ctx) {
  const blocked = inboxDelegatedBlock({ personalKeyOk: true });
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:read');
  if ('res' in auth) return auth.res;
  return getInboxThreadV1(req, { owner: auth.personId, ws: auth.user.id }, (await ctx.params).id);
}
