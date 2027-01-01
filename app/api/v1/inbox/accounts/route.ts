import { requireApiUser } from '@/lib/api-auth';
import { inboxDelegatedBlock } from '@/lib/inbox/api-v1';
import { listInboxAccountsV1 } from '@/lib/inbox/api-v1-more';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/inbox/accounts : las cuentas de WhatsApp y de correo de la bandeja de quien creó la key. */
export async function GET(req: Request) {
  const blocked = inboxDelegatedBlock({ personalKeyOk: true });
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:read');
  if ('res' in auth) return auth.res;
  return listInboxAccountsV1({ owner: auth.personId, ws: auth.user.id });
}
