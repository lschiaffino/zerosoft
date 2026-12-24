import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import type { TicketQuery } from '@/lib/groups-tickets';
import { jsonFilters, linesChatsCsv, linesTasksCsv, linesTicketsCsv, toCsv } from '@/lib/groups-export';
import { TICKET_STATUSES } from '@/lib/groups-rules';
import { chatGuard, groupsError, groupsSession, sessionViewer } from '@/lib/groups-http';
import { maskPhone, maskPhoneText } from '@/lib/groups-access';
import { recordAudit } from '@/lib/groups-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * CSV de chats, tickets, tareas o mensajes (?type=chats|tickets|tasks|messages, &chat=<id> para un chat). Solo admins y el
 * dueño del workspace: un export saca de la app, de una vez, conversaciones y datos de clientes.
 */
export async function GET(req: Request) {
  const s = await groupsSession({ admin: true });
  if (s instanceof NextResponse) return s;
  const p = new URL(req.url).searchParams;
  const type = p.get('type') ?? 'chats';
  const viewer = await sessionViewer(s);
  let body: string;
  if (type === 'chats') body = (await linesChatsCsv(s.ws, viewer)).csv;
  else if (type === 'tickets') {
    // Mismos filtros que la pantalla de tickets (estado, asignado, vencidos, búsqueda y campos propios).
    const status = p.get('status') ?? 'all';
    body = (
      await linesTicketsCsv(s.ws, viewer, {
        status: (['active', 'all', ...TICKET_STATUSES] as string[]).includes(status) ? (status as TicketQuery['status']) : 'all',
        assignee: p.get('assignee') === 'me' ? s.me : p.get('assignee') || undefined,
        breached: p.get('breached') === '1',
        q: p.get('q') ?? undefined,
        fields: jsonFilters(p.get('fields')),
      })
    ).csv;
  } else if (type === 'tasks') body = (await linesTasksCsv(s.ws, viewer)).csv;
  else if (type === 'messages') {
    const chat = p.get('chat');
    if (!chat) return groupsError(400, 'missing_chat');
    const guard = await chatGuard(s, chat);
    if (guard instanceof NextResponse) return guard;
    const rows = (await getDb()
      .prepare(
        `SELECT m.created_at, m.direction, m.sender_name, m.sender_phone, m.author_id, m.body, m.media_type, m.media_name, m.status, m.meta, m.number_id
         FROM groups_messages m WHERE m.chat_id = ? AND m.user_id = ? ORDER BY m.created_at LIMIT 50000`,
      )
      .all(chat, s.ws)) as Array<Record<string, unknown>>;
    // "@<dígitos>" → "@Nombre" (las notas internas no llevan menciones de WhatsApp).
    const { linesMentionTexts, storedMentions } = await import('@/lib/groups-wa-names');
    const named = await linesMentionTexts(
      s.ws,
      rows.map((r) => ({ numberId: r.direction === 'note' ? '' : String(r.number_id ?? ''), text: String(r.body ?? ''), mentions: storedMentions(r.meta as string | null) })),
      { mask: viewer.mask },
    );
    // Las notas internas (texto del equipo), con los teléfonos ocultos para quien se le ocultan, como en la conversación.
    rows.forEach((r, i) => (r.body = viewer.mask && r.direction === 'note' ? maskPhoneText(named[i]) : named[i]));
    const { getChat } = await import('@/lib/groups');
    const c = await getChat(s.ws, chat);
    if (p.get('format') === 'txt') {
      // Como el "Exportar chat" de WhatsApp (lib/chat-export-text.ts): sin las notas internas, que no son del chat.
      const { chatExportText, exportDisposition, exportLang, exportTimeZone, youLabel } = await import('@/lib/chat-export-text');
      const lang = exportLang(p.get('lang'));
      const name = c?.name ?? '';
      const lines = rows
        .filter((r) => r.direction !== 'note')
        .map((r) => {
          const phone = r.sender_phone ? String(r.sender_phone) : '';
          return {
            at: String(r.created_at ?? ''),
            author: String(r.sender_name || '') || (r.direction === 'out' ? youLabel(lang) : phone ? (viewer.mask ? maskPhone(phone) : `+${phone}`) : ''),
            text: viewer.mask ? maskPhoneText(String(r.body ?? '')) : String(r.body ?? ''),
            mediaType: String(r.media_type ?? ''),
            mediaName: String(r.media_name ?? ''),
            system: r.media_type === 'system',
          };
        });
      await recordAudit(s.ws, { chatId: chat, chatName: name, actorId: s.me, action: 'exported', detail: { type: 'messages', rows: lines.length } });
      return new NextResponse(chatExportText(name, lines, { lang, timeZone: exportTimeZone(p.get('tz')) }), {
        headers: { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': exportDisposition(name), 'cache-control': 'no-store' },
      });
    }
    body = toCsv([
      ['created_at', 'direction', 'sender_name', 'sender_phone', 'author_id', 'body', 'media_type', 'status'],
      ...rows.map((r) => [r.created_at, r.direction, r.sender_name, viewer.mask && r.sender_phone ? maskPhone(String(r.sender_phone)) : r.sender_phone, r.author_id, r.body, r.media_type, r.status]),
    ]);
    await recordAudit(s.ws, { chatId: chat, chatName: c?.name ?? '', actorId: s.me, action: 'exported', detail: { type: 'messages', rows: rows.length } });
  } else return groupsError(400, 'invalid_type');
  if (type !== 'messages') await recordAudit(s.ws, { chatId: null, actorId: s.me, action: 'exported', detail: { type } });
  return new NextResponse(body, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="groups-${type}-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
