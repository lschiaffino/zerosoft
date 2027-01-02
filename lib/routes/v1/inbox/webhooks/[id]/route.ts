import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, requireApiUser } from '@/lib/api-auth';
import { inboxDelegatedBlock } from '@/lib/inbox/api-v1';
import { deleteInboxWebhook, INBOX_WEBHOOK_EVENTS, setInboxWebhookActive, setInboxWebhookEvents } from '@/lib/inbox/webhooks';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/v1/inbox/webhooks/:id { active?, events? } : pausa o reanuda un webhook propio, o cambia qué eventos recibe. */
export async function PATCH(req: Request, ctx: Ctx) {
  const blocked = inboxDelegatedBlock({ personalKeyOk: true });
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:read');
  if ('res' in auth) return auth.res;
  const parsed = z
    .object({ active: z.boolean().optional(), events: z.array(z.enum(INBOX_WEBHOOK_EVENTS)).min(1).optional() })
    .refine((b) => b.active !== undefined || b.events !== undefined)
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, 'invalid_input', `Send { "active": true | false } and/or { "events": ${JSON.stringify(INBOX_WEBHOOK_EVENTS)} }.`);
  const id = (await ctx.params).id;
  const { active, events } = parsed.data;
  if (active !== undefined && !(await setInboxWebhookActive(auth.personId, id, active))) return apiError(404, 'not_found', 'Webhook not found.');
  if (events && !(await setInboxWebhookEvents(auth.personId, id, events))) return apiError(404, 'not_found', 'Webhook not found.');
  return NextResponse.json({ data: { ...(active !== undefined ? { active } : {}), ...(events ? { events } : {}) } });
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
