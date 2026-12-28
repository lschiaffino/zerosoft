import { z } from 'zod';
import { iJson, parseBody, withOwner, withOwnerWs } from '@/lib/inbox/http';
import { InboxError } from '@/lib/inbox/types';
import { inviteForMessage, respondToInvite } from '@/lib/inbox/invite';
import { limitByIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const messageId = z.string().min(1).max(120);

/**
 * La invitación de calendario de un correo de la persona (lib/inbox/invite.ts): ?message=<id>. Qué, cuándo, dónde,
 * su respuesta, si se puede responder desde acá y los eventos de su agenda que se pisan.
 */
export async function GET(req: Request) {
  const limited = await limitByIp(req, 'inbox-invite', 120, 60).catch(() => null);
  if (limited) return limited;
  const parsed = messageId.safeParse(new URL(req.url).searchParams.get('message'));
  return withOwnerWs(async (owner, { ws }) => {
    if (!parsed.success) throw new InboxError('invalid_input', 400);
    return iJson(await inviteForMessage(owner, ws, parsed.data));
  });
}

const respondSchema = z.object({ message: messageId, response: z.enum(['accepted', 'tentative', 'declined']) });

/** { message, response }: responde la invitación en el calendario de la persona (Google u Outlook, el de Cal). */
export async function POST(req: Request) {
  const limited = await limitByIp(req, 'inbox-invite-respond', 30, 60).catch(() => null);
  if (limited) return limited;
  return withOwner(async (owner) => {
    const body = await parseBody(req, respondSchema);
    return iJson({ ok: true, ...(await respondToInvite(owner, body.message, body.response)) });
  });
}
