import { requireApiUser } from '@/lib/api-auth';
import { inboxDelegatedBlock } from '@/lib/inbox/api-v1';
import { inboxMessageMediaV1 } from '@/lib/inbox/api-v1-more';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/inbox/messages/:id/media : el archivo (foto, audio, video, documento) de un mensaje de WhatsApp. */
export async function GET(req: Request, ctx: Ctx) {
  const blocked = inboxDelegatedBlock({ personalKeyOk: true });
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:read');
  if ('res' in auth) return auth.res;
  return inboxMessageMediaV1({ owner: auth.personId, ws: auth.user.id }, (await ctx.params).id);
}
