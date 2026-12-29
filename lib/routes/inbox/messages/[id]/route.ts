import { iJson, parseBody, withOwner } from '@/lib/inbox/http';
import { limitByIp } from '@/lib/rate-limit';
import { messageActionSchema } from '@/lib/inbox/schemas';
import { deleteForEveryone, editOwnMessage, forwardMessage, hideMessage, messageTranscript, pinMessage, reactToMessage, reportMessage, starMessage, unhideMessage } from '@/lib/inbox/wa-actions';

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

/**
 * Reaccionar, editar, destacar, fijar, borrar para mí, reenviar, reportar, votar en la encuesta o cambiar o cancelar
 * el evento propio de un mensaje de WhatsApp; reenviar un correo (forwardEmail: devuelve el hilo nuevo) o darse de
 * baja de su lista (unsubscribe).
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const limited = await limitByIp(req, 'inbox-message-action', 240, 60).catch(() => null);
  if (limited) return limited;
  // Un voto sale a WhatsApp como un mensaje: cuenta también en el tope de envíos (el mismo que mandar un mensaje).
  const peek = (await req
    .clone()
    .json()
    .catch(() => null)) as { action?: unknown } | null;
  if (peek?.action === 'vote' || peek?.action === 'rsvp' || peek?.action === 'event_edit' || peek?.action === 'forwardEmail' || peek?.action === 'unsubscribe') {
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
      case 'unhide':
        await unhideMessage(owner, id);
        break;
      case 'pin':
        return iJson({ ok: true, ...(await pinMessage(owner, id, true, new Date(), body.duration)) });
      case 'unpin':
        return iJson({ ok: true, ...(await pinMessage(owner, id, false)) });
      case 'forward':
        return iJson({ ok: true, ...(await forwardMessage(owner, id, body.to)) });
      case 'forwardEmail': {
        const { forwardEmail } = await import('@/lib/inbox/forward');
        const { getThread } = await import('@/lib/inbox/core');
        const t = await forwardEmail(owner, id, {
          to: body.to,
          cc: body.cc ?? '',
          bcc: body.bcc ?? '',
          ...(body.subject !== undefined ? { subject: body.subject } : {}),
          note: body.body,
          ...(body.includeAttachments === false ? { includeAttachments: false } : {}),
          uploads: body.attachments ?? [],
          ...(typeof body.receipts === 'boolean' ? { receipts: body.receipts } : {}),
        });
        return iJson({ ok: true, thread: await getThread(owner, t.id) }, 201);
      }
      case 'report':
        return iJson({ ok: true, ...(await reportMessage(owner, id, { block: body.block, leave: body.leave })) });
      case 'vote': {
        const { voteOnInboxPoll } = await import('@/lib/inbox/wa-polls');
        return iJson({ ok: true, poll: await voteOnInboxPoll(owner, id, body.options) });
      }
      case 'unsubscribe': {
        const { unsubscribeFromList } = await import('@/lib/inbox/unsubscribe');
        return iJson({ ok: true, ...(await unsubscribeFromList(owner, id)) });
      }
      case 'rsvp': {
        const { respondToInboxEvent } = await import('@/lib/inbox/wa-polls');
        return iJson({ ok: true, eventRsvps: await respondToInboxEvent(owner, id, body.response) });
      }
      case 'event_edit': {
        const { editInboxEvent } = await import('@/lib/inbox/wa-polls');
        return iJson({ ok: true, waEvent: await editInboxEvent(owner, id, body.cancel === true ? { cancel: true } : { event: body.event }) });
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
