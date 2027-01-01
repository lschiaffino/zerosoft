import { requireApiUser } from '@/lib/api-auth';
import { inboxDelegatedBlock, inboxThreadSendV1 } from '@/lib/inbox/api-v1';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/v1/inbox/threads/:id/messages { body, sendAt?, draft?, clientId? } : responder ya, programar o dejar el borrador. */
export async function POST(req: Request, ctx: Ctx) {
  const blocked = inboxDelegatedBlock({ personalKeyOk: true });
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:write');
  if ('res' in auth) return auth.res;
  return inboxThreadSendV1(req, { owner: auth.personId, ws: auth.user.id }, (await ctx.params).id);
}
