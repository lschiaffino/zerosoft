import { requireApiUser } from '@/lib/api-auth';
import { groupsUploadV1 } from '@/lib/groups-v1-more';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/v1/groups/uploads : sube un archivo (multipart `file`, o JSON { url } con una URL https pública) y
 * devuelve el `media` para mandarlo con POST /api/v1/groups/chats/:id/messages.
 */
export async function POST(req: Request) {
  const auth = await requireApiUser(req, 'groups:write');
  if ('res' in auth) return auth.res;
  return groupsUploadV1(req, auth);
}
