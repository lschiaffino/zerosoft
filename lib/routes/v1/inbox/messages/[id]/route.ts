import { requireApiUser } from '@/lib/api-auth';
import { inboxDelegatedBlock } from '@/lib/inbox/api-v1';
import { inboxMessageDeleteV1 } from '@/lib/inbox/api-v1-more';
import { limitByIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** DELETE /api/v1/inbox/messages/:id : borrar para todos un mensaje que mandó la cuenta. */
export async function DELETE(req: Request, ctx: Ctx) {
  const blocked = inboxDelegatedBlock({ personalKeyOk: true });
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:write');
  if ('res' in auth) return auth.res;
  const limited = await limitByIp(req, 'inbox-message-action', 240, 60).catch(() => null);
  if (limited) return limited;
  return inboxMessageDeleteV1({ owner: auth.personId, ws: auth.user.id }, (await ctx.params).id);
}
