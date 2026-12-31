import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, requireApiUser } from '@/lib/api-auth';
import { inboxDelegatedBlock } from '@/lib/inbox/api-v1';
import { deleteInboxWebhook, setInboxWebhookActive } from '@/lib/inbox/webhooks';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/v1/inbox/webhooks/:id { active } : pausa o reanuda un webhook propio. */
export async function PATCH(req: Request, ctx: Ctx) {
  const blocked = inboxDelegatedBlock({ personalKeyOk: true });
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:read');
  if ('res' in auth) return auth.res;
  const parsed = z.object({ active: z.boolean() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, 'invalid_input', 'Send { "active": true | false }.');
  if (!(await setInboxWebhookActive(auth.personId, (await ctx.params).id, parsed.data.active))) return apiError(404, 'not_found', 'Webhook not found.');
  return NextResponse.json({ data: { active: parsed.data.active } });
}

/** DELETE /api/v1/inbox/webhooks/:id : borra un webhook propio. */
export async function DELETE(req: Request, ctx: Ctx) {
  const blocked = inboxDelegatedBlock({ personalKeyOk: true });
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:read');
  if ('res' in auth) return auth.res;
  if (!(await deleteInboxWebhook(auth.personId, (await ctx.params).id))) return apiError(404, 'not_found', 'Webhook not found.');
  return new NextResponse(null, { status: 204 });
}
