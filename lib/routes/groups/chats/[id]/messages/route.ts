import { NextResponse } from 'next/server';
import { GroupsError, cleanContacts, getChatRow, getNumberRow, listMessages, messageByClientId, presenceWithName, sendGate, sendMessage, toMessageDto } from '@/lib/groups';
import { groupsError, groupsSession, handleGroupsError, readJson, sessionViewer, str } from '@/lib/groups-http';
import { canSeeChat, chatAccessSql, maskMessage, maskPresence } from '@/lib/groups-access';
import { limitWrites } from '@/lib/write-limit';
import { cleanClientId } from '@/lib/optimistic-send';
import { normalizePoll } from '@/lib/groups-polls';
import { normalizeEventDraft } from '@/lib/wa-event';
import { mediaFromBody } from '@/lib/groups-media-input';
import { onceInFlight } from '@/lib/send-once';
import { conditionalJson } from '@/lib/etag';
import { sameChatIds } from '@/lib/groups-same-chat';
import { searchChatMessages } from '@/lib/groups-chat-search';
import { speedTimer } from '@/lib/speed/collector';
import { chatLockBlocks } from '@/lib/chat-lock-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Mensajes del chat (los últimos ?limit=). ?after=<iso> trae solo los nuevos. ?before= trae los anteriores, al subir
 * en el hilo: acepta "<createdAt>~<seq>" del mensaje más viejo que ya se tiene (así no se saltea ni repite ninguno
 * cuando varios tienen la misma hora) o una fecha sola. Con If-None-Match y sin cambios responde 304.
 */
export async function GET(req: Request, ctx: Ctx) {
  // Lo que tarda, en la sección Velocidad de status.zerosoft.ai (lib/speed/).
  const speed = speedTimer('lines.poll');
  return (async () => {
    const s = await groupsSession();
    if (s instanceof NextResponse) return s;
    const id = (await ctx.params).id;
    // Quién mira y la fila del chat juntos; después el acceso y las filas del mismo chat en otras líneas, también
    // juntos (es el pedido del hilo cada pocos segundos: en Turso cada consulta en serie es una ida y vuelta). Nada
    // de lo leído sale si quien mira no ve el chat.
    const [viewer, chat] = await Promise.all([sessionViewer(s), getChatRow(s.ws, id)]);
    if (!chat) return groupsError(404, 'not_found');
    const [visible, chatIds, lockBlocks] = await Promise.all([canSeeChat(viewer, id), sameChatIds(s.ws, viewer, chat), chatLockBlocks('lines', s.me, id)]);
    if (!visible) return groupsError(404, 'not_found');
    // Un chat que quien mira bloqueó: sus mensajes, solo con la carpeta abierta con el PIN (lib/chat-lock.ts).
    if (lockBlocks) return groupsError(423, 'locked');
    const guard = { viewer };
    const p = new URL(req.url).searchParams;
    // ?q=: buscar en el chat (la lupa de la cabecera). ?before= pagina con la fecha del último resultado.
    const q = p.get('q');
    if (q !== null) {
      const r = await searchChatMessages(s.ws, guard.viewer, chatIds, q, { before: p.get('before') || undefined, limit: Number(p.get('limit')) || 30 });
      return NextResponse.json({ hits: r.hits, more: r.more });
    }
    const after = p.get('after') || undefined;
    // ?before=<createdAt>: los anteriores (el hilo carga más al subir).
    const before = p.get('before') || undefined;
    const limit = Number(p.get('limit')) || undefined;
    // El mismo chat en otras líneas que quien mira ve (chatIds): el hilo junta los mensajes de todas.
    const [messages, presence] = await Promise.all([
      listMessages(s.ws, id, { after, before, limit, chatIds, hiddenFor: s.me }),
      // Escribiendo, grabando o en línea (llega por webhook; dura unos segundos).
      presenceWithName(chat).catch(() => null),
    ]);
    return conditionalJson(req, {
      messages: messages.map((m) => maskMessage(guard.viewer, m)),
      presence: maskPresence(guard.viewer, presence),
      // 1:1: "últ. vez" (llega con el aviso de que se fue, que también despierta al hilo abierto).
      ...(chat.kind === 'dm' && chat.last_seen_at ? { lastSeenAt: chat.last_seen_at } : {}),
      // Si el chat espera respuesta: el aviso de arriba del hilo se actualiza con cada relectura (una respuesta desde el
      // teléfono, de otra persona o de alguien del equipo lo saca sin volver a abrir el chat).
      waiting: { awaitingSince: chat.awaiting_since, flagged: Boolean(chat.flagged_at) },
    });
  })().finally(speed);
}

/** Manda texto, media (ver mediaFromBody), una encuesta ({ poll: { question, options, multi } }), contactos ({ contacts: [{ name, phone }] }), un evento ({ event: { name, start, end?, place?, description? } }) o una nota interna ({ note: true }). */
export async function POST(req: Request, ctx: Ctx) {
  // Lo que tarda, en la sección Velocidad de status.zerosoft.ai (lib/speed/).
  const speed = speedTimer('lines.send');
  return (async () => {
    const s = await groupsSession();
    if (s instanceof NextResponse) return s;
    const id = (await ctx.params).id;
    // Lo que no depende entre sí va junto (en Turso cada consulta es una ida y vuelta): el tope de escrituras de la
    // persona, quién mira y el chat; después, si puede verlo, la línea. Nada sale ni se manda sin pasar el acceso.
    const b = await readJson(req);
    const clientId = cleanClientId(b.clientId);
    // Si es un reintento del mismo envío (mismo clientId), el mensaje ya guardado viene en la misma vuelta.
    const [limited, viewer, chat, existing] = await Promise.all([
      limitWrites('groups', s.me),
      sessionViewer(s),
      getChatRow(s.ws, id),
      clientId ? messageByClientId(id, clientId) : Promise.resolve(null),
    ]);
    if (limited) return limited;
    if (!chat) return groupsError(404, 'not_found');
    // Sin restricciones (dueño y admins) el chat del workspace ya es visible: no hace falta otra consulta, y el tope
    // de envíos de la línea se cuenta junto con leer la línea. Con restricciones, primero el acceso.
    const open = chatAccessSql(viewer) === null;
    const note = b.note === true;
    // Lo que se pide mandar se valida antes de contar el envío contra el tope de la línea: un pedido mal armado
    // (vacío, archivo que no se acepta, encuesta inválida) no le gasta envíos a nadie.
    // { url, mimetype, filename, size?, kind?: 'voice' | 'sticker' | 'document' | ..., width?, height?, duration? }
    let media: ReturnType<typeof mediaFromBody>;
    let poll: ReturnType<typeof normalizePoll> | null = null;
    let event: ReturnType<typeof normalizeEventDraft> | null = null;
    const contacts = Array.isArray(b.contacts) ? (b.contacts as Array<{ name: string; phone: string }>) : null;
    try {
      media = mediaFromBody(b.media, req);
      if (b.poll != null) {
        try {
          poll = normalizePoll(b.poll);
        } catch (err) {
          throw new GroupsError((err as Error).message);
        }
      }
      if (b.event != null) {
        try {
          event = normalizeEventDraft(b.event);
        } catch {
          throw new GroupsError('invalid_event');
        }
        if (poll || contacts || media) throw new GroupsError('invalid_event');
      }
      if (contacts && cleanContacts(contacts).length === 0) throw new GroupsError('invalid_contact_card');
      if (!poll && !contacts && !event && !media && !(str(b.body) ?? '').trim()) throw new GroupsError('empty_message');
      if ((poll || contacts || event) && note) throw new GroupsError('invalid_poll');
    } catch (err) {
      return handleGroupsError(err);
    }
    // Ya mandado (reintento): no cuenta otra vez contra el tope de la línea.
    if (existing && existing.chat_id === id && existing.user_id === s.ws) {
      if (!open && !(await canSeeChat(viewer, id).catch(() => false))) return groupsError(404, 'not_found');
      return NextResponse.json(maskMessage(viewer, toMessageDto(existing)), { status: 201 });
    }
    // Todo lo que sigue (acceso, tope de envíos, WhatsApp) corre una sola vez por clientId a la vez en esta instancia:
    // un segundo pedido igual mientras el primero está saliendo espera a ese y devuelve el mismo mensaje.
    return onceInFlight(
      clientId ? `lines:${id}:${clientId}` : null,
      async () => {
        let visible: boolean;
        let number: Awaited<ReturnType<typeof getNumberRow>>;
        let gated = false;
        try {
          if (open && !note) {
            [number] = await Promise.all([getNumberRow(s.ws, chat.number_id), sendGate(chat.number_id)]);
            visible = true;
            gated = true;
          } else if (open) {
            number = await getNumberRow(s.ws, chat.number_id);
            visible = true;
          } else {
            [visible, number] = await Promise.all([canSeeChat(viewer, id), getNumberRow(s.ws, chat.number_id)]);
          }
        } catch (err) {
          return handleGroupsError(err);
        }
        if (!visible) return groupsError(404, 'not_found');
        try {
          const msg = await sendMessage(
            s.ws,
            s.me,
            id,
            {
              poll,
              body: str(b.body) ?? '',
              replyToId: str(b.replyToId, 100) || null,
              note,
              media,
              clientId,
              ...(contacts ? { contacts } : {}),
              ...(event ? { event } : {}),
              // { linkPreview: false }: el texto sale sin la vista previa del link (la persona la sacó al escribir).
              ...(b.linkPreview === false ? { linkPreview: false } : {}),
              ...(Array.isArray(b.mentions) ? { mentions: (b.mentions as unknown[]).filter((m): m is string => typeof m === 'string').slice(0, 50) } : {}),
            },
            { chat, number, gated, existing: null },
          );
          return NextResponse.json(maskMessage(viewer, msg), { status: 201 });
        } catch (err) {
          return handleGroupsError(err);
        }
      },
      async () => {
        const saved = clientId ? await messageByClientId(id, clientId) : null;
        if (!saved) return groupsError(502, 'send_failed');
        if (!open && !(await canSeeChat(viewer, id).catch(() => false))) return groupsError(404, 'not_found');
        return NextResponse.json(maskMessage(viewer, toMessageDto(saved)), { status: 201 });
      },
      {
        // Salió (o quedó guardado como no enviado, con su clientId): lo demás (sin acceso, tope de envíos) suelta la
        // clave y el reintento vuelve a probar.
        ok: (res) => res.status === 201,
        // Un archivo tarda más: el servidor espera hasta 90 s al gateway.
        ...(media ? { waitMs: 95_000 } : {}),
      },
    );
  })().finally(speed);
}
