import { iJson, parseBody, withOwner } from '@/lib/inbox/http';
import { limitByIp } from '@/lib/rate-limit';
import { messageActionSchema } from '@/lib/inbox/schemas';
import { deleteForEveryone, editOwnMessage, forwardMessage, hideMessage, messageTranscript, pinMessage, reactToMessage, reportMessage, starMessage } from '@/lib/inbox/wa-actions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** La transcripción guardada de un audio ({ transcript: null } si todavía no se hizo). */
export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withOwner(async (owner) => iJson({ transcript: await messageTranscript(owner, id, false) }));
}

/** Transcribe el audio (una sola vez; los largos con resumen). */
export async function POST(req: Request, ctx: Ctx) {
  const limited = await limitByIp(req, 'inbox-transcribe', 60, 60).catch(() => null);
  if (limited) return limited;
  const { id } = await ctx.params;
  // ?force=1: el audio se acaba de volver a bajar.
  const force = new URL(req.url).searchParams.get('force') === '1';
  return withOwner(async (owner) => iJson({ transcript: await messageTranscript(owner, id, true, force) }));
}

/** Reaccionar, editar, destacar, fijar, borrar para mí, reenviar, reportar o votar en la encuesta de un mensaje de WhatsApp. */
export async function PATCH(req: Request, ctx: Ctx) {
  const limited = await limitByIp(req, 'inbox-message-action', 240, 60).catch(() => null);
  if (limited) return limited;
  // Un voto sale a WhatsApp como un mensaje: cuenta también en el tope de envíos (el mismo que mandar un mensaje).
  const peek = (await req
    .clone()
    .json()
    .catch(() => null)) as { action?: unknown } | null;
  if (peek?.action === 'vote') {
    const sendLimited = await limitByIp(req, 'inbox-send', 120, 60).catch(() => null);
    if (sendLimited) return sendLimited;
  }
  const { id } = await ctx.params;
  return withOwner(async (owner) => {
    const body = await parseBody(req, messageActionSchema);
    switch (body.action) {
      case 'react':
        await reactToMessage(owner, id, body.emoji);
        break;
      case 'edit':
        await editOwnMessage(owner, id, body.body);
        break;
      case 'star':
      case 'unstar':
        await starMessage(owner, id, body.action === 'star');
        break;
      case 'hide':
        await hideMessage(owner, id);
        break;
      case 'pin':
      case 'unpin':
        return iJson({ ok: true, ...(await pinMessage(owner, id, body.action === 'pin')) });
      case 'forward':
        return iJson({ ok: true, ...(await forwardMessage(owner, id, body.to)) });
      case 'report':
        return iJson({ ok: true, ...(await reportMessage(owner, id, { block: body.block, leave: body.leave })) });
      case 'vote': {
        const { voteOnInboxPoll } = await import('@/lib/inbox/wa-polls');
        return iJson({ ok: true, poll: await voteOnInboxPoll(owner, id, body.options) });
      }
    }
    return iJson({ ok: true });
  });
}

/** Borrar para todos (solo lo propio). */
export async function DELETE(req: Request, ctx: Ctx) {
  const limited = await limitByIp(req, 'inbox-message-action', 240, 60).catch(() => null);
  if (limited) return limited;
  const { id } = await ctx.params;
  return withOwner(async (owner) => {
    await deleteForEveryone(owner, id);
    return iJson({ ok: true });
  });
}
