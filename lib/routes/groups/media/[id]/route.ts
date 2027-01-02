import { NextResponse } from 'next/server';
import { getChatRow, getMessageRow, getNumberRow, retryInboundMedia } from '@/lib/groups';
import { getDb } from '@/lib/db';
import { isPdf, validDocThumb, validPages } from '@/lib/wa-doc-thumb';
import { chatGuard, groupsError, groupsSession } from '@/lib/groups-http';
import { serveMessageMedia } from '@/lib/groups-media-serve';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Media de un mensaje (lib/groups-media-serve.ts). Solo para quien ve el chat. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  return serveMessageMedia(req, s.ws, (await ctx.params).id, async (chatId) => {
    const g = await chatGuard(s, chatId);
    return g instanceof NextResponse ? g : null;
  });
}

/**
 * "Bajar de nuevo" un archivo recibido que no está (Evolution): lo vuelve a
 * pedir; con la clave del archivo, el gateway lo baja de WhatsApp o le pide al
 * teléfono que lo vuelva a subir. Responde la URL nueva, o si ya no está.
 */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const msg = await getMessageRow(s.ws, (await ctx.params).id);
  if (!msg?.media_type) return groupsError(404, 'not_found');
  const guard = await chatGuard(s, msg.chat_id);
  if (guard instanceof NextResponse) return guard;
  const chat = await getChatRow(s.ws, msg.chat_id);
  const number = chat ? await getNumberRow(s.ws, chat.number_id) : null;
  if (!chat || !number || number.provider === 'cloud' || number.provider === 'waha') return groupsError(404, 'not_found');
  const r = await retryInboundMedia(number, msg, chat.provider_chat_id);
  if ('url' in r) return NextResponse.json({ url: r.url });
  if ('gone' in r) return NextResponse.json({ gone: true }, { status: 410 });
  if ('offline' in r) return NextResponse.json({ offline: true }, { status: 409 });
  return NextResponse.json({ pending: true }, { status: 503 });
}

/**
 * Guarda la vista previa de la primera página de un PDF (la dibujó el
 * navegador de quien lo vio primero): un JPEG chico validado por sus bytes,
 * solo en un PDF que todavía no tiene. Después llega con el mensaje.
 */
export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const msg = await getMessageRow(s.ws, (await ctx.params).id);
  if (!msg) return groupsError(404, 'not_found');
  const guard = await chatGuard(s, msg.chat_id);
  if (guard instanceof NextResponse) return guard;
  const body = (await req.json().catch(() => null)) as { thumb?: unknown; pages?: unknown } | null;
  const thumb = validDocThumb(body?.thumb);
  if (!thumb || !isPdf(msg.media_type, msg.media_name)) return groupsError(400, 'invalid_input');
  let meta: { media?: Record<string, unknown> } & Record<string, unknown> = {};
  try {
    meta = JSON.parse(msg.meta || '{}') as typeof meta;
  } catch {
    meta = {};
  }
  if (!meta.media?.thumbnail) {
    const pages = validPages(body?.pages);
    const media = { kind: 'document', ...(meta.media ?? {}), thumbnail: thumb, ...(pages && !meta.media?.pages ? { pages } : {}) };
    await getDb().prepare('UPDATE groups_messages SET meta = ? WHERE id = ? AND user_id = ?').run(JSON.stringify({ ...meta, media }), msg.id, s.ws);
  }
  return NextResponse.json({ ok: true });
}
