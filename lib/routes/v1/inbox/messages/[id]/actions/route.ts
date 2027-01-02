import { requireApiUser } from '@/lib/api-auth';
import { inboxDelegatedBlock } from '@/lib/inbox/api-v1';
import { inboxMessageActionV1 } from '@/lib/inbox/api-v1-more';
import { limitByIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/inbox/messages/:id/actions { action, ... } : reaccionar (emoji vacío la saca), editar, destacar,
 * fijar, ocultar para mí, reenviar a otros chats, reenviar un correo, votar en una encuesta o responder un evento.
 */
export async function POST(req: Request, ctx: Ctx) {
  const blocked = inboxDelegatedBlock({ personalKeyOk: true });
  if (blocked) return blocked;
  const auth = await requireApiUser(req, 'inbox:write');
  if ('res' in auth) return auth.res;
  const limited = await limitByIp(req, 'inbox-message-action', 240, 60).catch(() => null);
  if (limited) return limited;
  return inboxMessageActionV1(req, { owner: auth.personId, ws: auth.user.id }, (await ctx.params).id);
}
