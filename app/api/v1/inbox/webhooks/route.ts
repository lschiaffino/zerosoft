import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, requireApiUser } from '@/lib/api-auth';
import { inboxDelegatedBlock } from '@/lib/inbox/api-v1';
import { createInboxWebhook, DEFAULT_INBOX_WEBHOOK_EVENTS, INBOX_WEBHOOK_EVENTS, InboxWebhookError, listInboxWebhooks, MAX_INBOX_WEBHOOKS } from '@/lib/inbox/webhooks';
import { UnsafeUrlError } from '@/lib/safe-fetch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const createSchema = z.object({
  url: z.string().trim().url().max(2000),
  events: z.array(z.enum(INBOX_WEBHOOK_EVENTS)).min(1).default(DEFAULT_INBOX_WEBHOOK_EVENTS),
  /** No recibir lo que mande esta misma key (o esta conexión del MCP): para que un bot no se conteste a sí mismo. */
  excludeOwnApiKey: z.boolean().default(false),
});

/** GET /api/v1/inbox/webhooks : los webhooks personales de Inbox de quien creó la key (nunca los de otro miembro). */
export async function GET(req: Request) {
  const blocked = inboxDelegatedBlock({ personalKeyOk: true });
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:read');
  if ('res' in auth) return auth.res;
  return NextResponse.json({ data: await listInboxWebhooks(auth.personId), events: INBOX_WEBHOOK_EVENTS });
}

/** POST /api/v1/inbox/webhooks { url, events?, excludeOwnApiKey? } : crea uno; el secret para verificar la firma sale una sola vez. */
export async function POST(req: Request) {
  const blocked = inboxDelegatedBlock({ personalKeyOk: true });
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:read');
  if ('res' in auth) return auth.res;
  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, 'invalid_input', `Send { "url": "https://…", "events": ${JSON.stringify(INBOX_WEBHOOK_EVENTS)}, "excludeOwnApiKey": true | false }.`);
  try {
    const { id, secret } = await createInboxWebhook(auth.user.id, auth.personId, parsed.data);
    return NextResponse.json({ data: { id, url: parsed.data.url, events: parsed.data.events, excludeOwnApiKey: parsed.data.excludeOwnApiKey, secret } }, { status: 201 });
  } catch (err) {
    if (err instanceof InboxWebhookError && err.code === 'limit') return apiError(409, 'limit', `At most ${MAX_INBOX_WEBHOOKS} Inbox webhooks per person.`);
    if (err instanceof UnsafeUrlError) return apiError(400, 'unsafe_url', 'The URL must be public (https, not a private or local address).');
    throw err;
  }
}
