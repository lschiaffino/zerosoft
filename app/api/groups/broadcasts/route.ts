import { after, NextResponse } from 'next/server';
import { isFileUrlPath } from '@/lib/files/url';
import { createBroadcast, listBroadcasts, listScheduledMessages, maskBroadcast, processBroadcasts, skipReplied } from '@/lib/groups-broadcasts';
import { chatGuard, groupsSession, handleGroupsError, readJson, sessionViewer, str, strArr } from '@/lib/groups-http';
import { maskChat, visibleChatIds } from '@/lib/groups-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Los envíos del workspace. Con ?view=scheduled, los mensajes programados que
 * todavía no salieron ({ scheduled }), con su chat: los de un chat (&chat=) o
 * todos; &mine=1 deja solo los de quien pregunta.
 */
export async function GET(req: Request) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const p = new URL(req.url).searchParams;
  const chatId = p.get('chat') || undefined;
  // Acceso por etiqueta o por línea: nada de un chat que la persona no ve.
  if (chatId) {
    const g = await chatGuard(s, chatId);
    if (g instanceof NextResponse) return g;
  }
  if (p.get('view') === 'scheduled') {
    // "Cancelar si responde": fuera los que ya respondieron, sin esperar al cron.
    await skipReplied({ ws: s.ws }).catch(() => 0);
    const viewer = await sessionViewer(s);
    const scheduled = await listScheduledMessages(s.ws, s.me, {
      chatId,
      mine: p.get('mine') === '1',
      visible: await visibleChatIds(viewer),
      mask: (c) => maskChat(viewer, c),
    });
    return NextResponse.json({ scheduled: scheduled.map((x) => maskBroadcast(viewer.mask, x)) });
  }
  const kind = p.get('kind') === 'scheduled' || p.get('kind') === 'broadcast' ? (p.get('kind') as 'scheduled' | 'broadcast') : undefined;
  const viewer = await sessionViewer(s);
  const broadcasts = await listBroadcasts(s.ws, { kind, chatId, visible: await visibleChatIds(viewer) });
  return NextResponse.json({ broadcasts: broadcasts.map((x) => maskBroadcast(viewer.mask, x)) });
}

/**
 * Crea un envío masivo o un mensaje programado: { chatIds, body, media?,
 * scheduledAt?, perMinute?, name?, kind?, replyToId?, mentions?, stopOnReply? }. Si es para ahora, el primer lote
 * sale después de responder; el resto, con el cron de cada minuto.
 */
export async function POST(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const b = await readJson(req);
  const m = b.media && typeof b.media === 'object' ? (b.media as Record<string, unknown>) : null;
  // Acceso por etiqueta: solo a chats que la persona ve.
  const viewer = await sessionViewer(s);
  const visible = await visibleChatIds(viewer);
  try {
    const broadcast = await createBroadcast(s.ws, s.me, {
      numberId: str(b.numberId, 100),
      name: str(b.name, 120),
      body: str(b.body) ?? '',
      media:
        m && typeof m.url === 'string' && (isFileUrlPath(m.url) || /^(https:\/\/|\/uploads\/)/.test(m.url))
          ? {
              // /api/files/… queda relativa (privada: al salir se manda en base64). Uno de antes en /uploads/ se completa con el origen.
              url: isFileUrlPath(m.url) || !m.url.startsWith('/') ? m.url : `${(process.env.NEXTAUTH_URL || new URL(req.url).origin).replace(/\/$/, '')}${m.url}`,
              mimetype: str(m.mimetype, 100) || 'application/octet-stream', filename: str(m.filename, 200) || 'file',
              // Nota de voz grabada ("Enviar más tarde" desde la grabadora): sale como nota de voz.
              ...(m.kind === 'voice' || m.voice === true ? { kind: 'voice' as const, duration: Number(m.duration) || 0 } : {}) }
          : null,
      chatIds: strArr(b.chatIds, 2000).filter((id) => !visible || visible.has(id)),
      poll: b.poll ?? null,
      replyToId: str(b.replyToId, 100) || null,
      // Menciones de un programado a un grupo: [{ phone, label }] (se validan al guardar).
      mentions: b.mentions ?? null,
      scheduledAt: str(b.scheduledAt, 40) || null,
      perMinute: Number(b.perMinute) || undefined,
      kind: b.kind === 'scheduled' ? 'scheduled' : 'broadcast',
      // A un chat que escriba antes de que salga no le sale.
      stopOnReply: b.stopOnReply === true,
    });
    if (Date.parse(broadcast.scheduledAt) <= Date.now() + 1000) {
      after(() => processBroadcasts({ broadcastId: broadcast.id, budgetMs: 25_000 }).catch(() => null));
    }
    return NextResponse.json(maskBroadcast(viewer.mask, broadcast), { status: 201 });
  } catch (err) {
    return handleGroupsError(err);
  }
}
