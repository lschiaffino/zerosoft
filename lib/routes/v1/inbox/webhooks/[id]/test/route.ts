import { NextResponse } from 'next/server';
import { apiError, requireApiUser } from '@/lib/api-auth';
import { inboxDelegatedBlock } from '@/lib/inbox/api-v1';
import { pingInboxWebhook } from '@/lib/inbox/webhooks';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/v1/inbox/webhooks/:id/test : manda un ping firmado a la URL de un webhook propio. */
export async function POST(req: Request, ctx: Ctx) {
  const blocked = inboxDelegatedBlock({ personalKeyOk: true });
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:read');
  if ('res' in auth) return auth.res;
  if (!(await pingInboxWebhook(auth.personId, (await ctx.params).id))) return apiError(404, 'not_found', 'Webhook not found.');
  return NextResponse.json({ data: { sent: true } });
}
