import { requireApiUser } from '@/lib/api-auth';
import { groupsMessageDeleteV1 } from '@/lib/groups-v1-more';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** DELETE /api/v1/groups/messages/:id : borra una nota, o un mensaje propio para todos en WhatsApp. */
export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await requireApiUser(req, 'groups:write');
  if ('res' in auth) return auth.res;
  return groupsMessageDeleteV1(auth, (await ctx.params).id);
}
