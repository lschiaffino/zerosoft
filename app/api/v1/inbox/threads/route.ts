import { apiError, requireApiUser } from '@/lib/api-auth';
import { inboxDelegatedBlock, listInboxThreadsV1 } from '@/lib/inbox/api-v1';
import { API_COMPOSE_PER_HOUR, composeInboxV1 } from '@/lib/inbox/api-v1-more';
import { limitByIp, rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/inbox/threads?view=&q=&folder=&account=&limit=&cursor= : chats e hilos de la bandeja de quien creó la key. */
export async function GET(req: Request) {
  const blocked = inboxDelegatedBlock({ personalKeyOk: true });
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:read');
  if ('res' in auth) return auth.res;
  return listInboxThreadsV1(req, { owner: auth.personId, ws: auth.user.id });
}

/**
 * POST /api/v1/inbox/threads : chat nuevo de WhatsApp ({ channel: "whatsapp", to, accountId?, body?, attachments? })
 * o correo nuevo ({ channel: "email", to, subject, body, cc?, bcc?, attachments? }). Devuelve el chat.
 */
export async function POST(req: Request) {
  const blocked = inboxDelegatedBlock({ personalKeyOk: true });
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:write');
  if ('res' in auth) return auth.res;
  const limited = await limitByIp(req, 'inbox-compose', 120, 60).catch(() => null);
  if (limited) return limited;
  const hourly = await rateLimit(`inbox-api-compose:${auth.personId}`, API_COMPOSE_PER_HOUR, 3600).catch(() => null);
  if (hourly && !hourly.ok) return apiError(429, 'rate_limited', `Up to ${API_COMPOSE_PER_HOUR} new chats per hour through the API.`);
  return composeInboxV1(req, { owner: auth.personId, ws: auth.user.id });
}
