import { createScheduled, listMessages } from '@/lib/inbox/core';
import { iFail, iJson, inboxOwner, parseBody, withOwner } from '@/lib/inbox/http';
import { limitByIp } from '@/lib/rate-limit';
import { sendCardSchema, sendSchema } from '@/lib/inbox/schemas';
import { sendToThread } from '@/lib/inbox/send';
import { InboxError } from '@/lib/inbox/types';
import { sendWaCard, sendWaMessage } from '@/lib/inbox/wa-actions';
import { speedTimer } from '@/lib/speed/collector';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Mensajes anteriores a ?before= (el `cursor` de la página que ya se tiene, o una fecha), al subir en la conversación: { messages, more, cursor }. */
export async function GET(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withOwner(async (owner) => {
    const before = new URL(req.url).searchParams.get('before') ?? undefined;
    return iJson(await listMessages(owner, id, { before }));
  });
}

/** Manda ya, o programa el envío con sendAt. */
export async function POST(req: Request, ctx: Ctx) {
  // Lo que tarda, en la sección Velocidad de status.zerosoft.ai (lib/speed/).
  const speed = speedTimer('inbox.send');
  return (async () => {
    // El límite por IP y la sesión, a la vez: no dependen uno de la otra y cada uno es una ida a la base.
    const [limited, a, { id }] = await Promise.all([limitByIp(req, 'inbox-send', 120, 60).catch(() => null), inboxOwner(), ctx.params]);
    if (limited) return limited;
    if ('res' in a) return a.res;
    const owner = a.owner;
    try {
      // Encuesta, tarjetas de contacto o evento (el menú + de WhatsApp): otro cuerpo, sin texto.
      const raw = (await req
        .clone()
        .json()
        .catch(() => null)) as Record<string, unknown> | null;
      if (raw && (raw.poll || raw.contacts || raw.event)) {
        const card = await parseBody(req, sendCardSchema);
        await sendWaCard(owner, id, card, card.clientId);
        const page = await listMessages(owner, id);
        return iJson({ messages: page.messages, more: page.more, cursor: page.cursor }, 201);
      }
      const body = await parseBody(req, sendSchema);
      const uploads = body.attachments ?? [];
      // Sin texto solo un correo con adjuntos; programar con adjuntos de correo todavía no (sale ya).
      if (!body.body.trim() && !uploads.length) throw new InboxError('invalid_input', 400);
      if (uploads.length && (body.sendAt || body.replyTo || body.mentions?.length || body.linkPreview === false)) throw new InboxError('invalid_input', 400);
      // Copia oculta: solo en una respuesta de correo (con WhatsApp no va).
      if (body.bcc?.length && (body.replyTo || body.mentions?.length || body.linkPreview === false)) throw new InboxError('invalid_input', 400);
      if (body.sendAt)
        return iJson({ scheduled: await createScheduled(owner, id, body.body, body.sendAt, new Date(), { ...(body.replyAll === false ? { replyAll: false } : {}), ...(body.bcc?.length ? { bcc: body.bcc } : {}) }) }, 201);
      const noPreview = body.linkPreview === false ? { linkPreview: false } : {};
      // Un correo que pide respuesta puede dejar un recordatorio (lib/inbox/auto-remind.ts): el campo avisa con Deshacer.
      let autoReminder: string | null = null;
      if (body.replyTo || body.mentions?.length || body.linkPreview === false) {
        await sendWaMessage(owner, id, body.body, { replyTo: body.replyTo, mentions: body.mentions, clientId: body.clientId, ...noPreview });
      } else
        ({ autoReminder } = await sendToThread(owner, id, body.body, body.clientId, uploads, {
          ...(typeof body.receipts === 'boolean' ? { receipts: body.receipts } : {}),
          ...(body.replyAll === false ? { replyAll: false } : {}),
          ...(body.bcc?.length ? { toBcc: body.bcc } : {}),
        }));
      const page = await listMessages(owner, id);
      return iJson({ messages: page.messages, more: page.more, cursor: page.cursor, ...(autoReminder ? { autoReminder } : {}) }, 201);
    } catch (err) {
      return iFail(err);
    }
  })().finally(speed);
}
