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
  const q = new URL(req.url).searchParams;
  if (q.get('export') === 'txt') return exportChat(id, q);
  return withOwner(async (owner) => {
    // Un chat que la persona bloqueó: sus mensajes, solo con la carpeta abierta con el PIN (lib/chat-lock.ts).
    const { chatLockBlocks } = await import('@/lib/chat-lock-http');
    if (await chatLockBlocks('inbox', owner, id)) return iJson({ error: 'locked' }, 423);
    const before = q.get('before') ?? undefined;
    return iJson(await listMessages(owner, id, { before }));
  });
}

/**
 * Exportar chat, como el de WhatsApp: todo el chat en un .txt (lib/chat-export-text.ts), de lo más viejo a lo más
 * nuevo, en la zona horaria (?tz=) y el idioma (?lang=) de la pantalla. Solo los mensajes que la persona tiene acá
 * (los borrados para mí no salen), con tope de 20 000.
 */
async function exportChat(id: string, q: URLSearchParams): Promise<Response> {
  const a = await inboxOwner();
  if ('res' in a) return a.res;
  const owner = a.owner;
  try {
    const { getThread } = await import('@/lib/inbox/core');
    const { chatExportText, exportDisposition, exportLang, exportTimeZone, youLabel } = await import('@/lib/chat-export-text');
    const thread = await getThread(owner, id);
    if (thread.channel !== 'whatsapp') throw new InboxError('invalid_input', 400);
    const lang = exportLang(q.get('lang'));
    const pages: Awaited<ReturnType<typeof listMessages>>['messages'][] = [];
    let before: string | undefined;
    for (let n = 0, total = 0; n < 40 && total < 20000; n++) {
      const page = await listMessages(owner, id, { before, limit: 500 });
      pages.unshift(page.messages);
      total += page.messages.length;
      if (!page.more || !page.cursor || !page.messages.length) break;
      before = page.cursor;
    }
    const you = youLabel(lang);
    const lines = pages.flat().map((m) => ({
      at: m.sentAt,
      author: m.fromMe ? you : m.senderName || m.senderHandle,
      // "@<dígitos>" → "@Nombre", como se ve en la conversación.
      text: m.body.replace(/@(\d{5,})/g, (all, d: string) => (m.mentionNames?.[d]?.name ? `@${m.mentionNames[d].name}` : all)),
      mediaType: m.mediaType,
      mediaName: m.mediaName,
      revoked: m.revoked,
      system: m.mediaType === 'system',
    }));
    return new Response(chatExportText(thread.title, lines, { lang, timeZone: exportTimeZone(q.get('tz')) }), {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': exportDisposition(thread.title), 'cache-control': 'no-store' },
    });
  } catch (err) {
    return iFail(err);
  }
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
      // Desde un alias: solo una respuesta de correo.
      if (body.from && (body.replyTo || body.mentions?.length || body.linkPreview === false)) throw new InboxError('invalid_input', 400);
      if (body.sendAt)
        return iJson({ scheduled: await createScheduled(owner, id, body.body, body.sendAt, new Date(), { ...(body.replyAll === false ? { replyAll: false } : {}), ...(body.bcc?.length ? { bcc: body.bcc } : {}), ...(body.from ? { from: body.from } : {}) }) }, 201);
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
          ...(body.from ? { from: body.from } : {}),
        }));
      const page = await listMessages(owner, id);
      return iJson({ messages: page.messages, more: page.more, cursor: page.cursor, ...(autoReminder ? { autoReminder } : {}) }, 201);
    } catch (err) {
      return iFail(err);
    }
  })().finally(speed);
}
