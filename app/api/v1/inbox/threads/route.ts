import { requireApiUser } from '@/lib/api-auth';
import { inboxDelegatedBlock, listInboxThreadsV1 } from '@/lib/inbox/api-v1';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/inbox/threads?view=&q=&folder=&account=&limit=&cursor= : chats e hilos de la bandeja de quien creó la key. */
export async function GET(req: Request) {
  const blocked = inboxDelegatedBlock();
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:read');
  if ('res' in auth) return auth.res;
  return listInboxThreadsV1(req, { owner: auth.personId, ws: auth.user.id });
}
