import { getDb } from './db';
import { chatAccessSql, maskChatName, maskPhoneText, type GroupsViewer } from './groups-access';
import { lockedSql } from './chat-lock';
import { SEARCH_KIND_PAGE, linesKindSql, linksIn, type KindItem, type SearchKind } from './wa-search-kinds';

function likeArg(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * Lines: buscar por tipo (lib/wa-search-kinds.ts). Las fotos, videos, links, audios o documentos de todos los chats
 * que quien mira ve (por línea y etiqueta, como la lista), lo más nuevo primero. Sin los borrados para todos, las
 * notas internas, los chats eliminados de la lista ni los bloqueados con PIN (como la búsqueda de la bandeja).
 * `q` filtra por el texto, el nombre del archivo o el del chat; `before` pagina (la fecha del último de la página).
 * Con los teléfonos ocultos, el nombre del chat, el de quien lo mandó y el texto salen enmascarados.
 */
export async function messagesByKind(viewer: GroupsViewer, kind: SearchKind, q = '', before?: string): Promise<{ items: KindItem[]; more: boolean }> {
  const where = ['m.user_id = ?', "m.direction IN ('in', 'out')", 'm.deleted_at IS NULL', 'c.hidden_at IS NULL', linesKindSql(kind)];
  const args: Array<string | number> = [viewer.ws];
  const access = chatAccessSql(viewer);
  if (access) {
    where.push(access.sql);
    args.push(...access.args);
  }
  const lk = lockedSql('lines', viewer.me, 'c', false);
  where.push(lk.sql);
  args.push(...lk.args);
  const text = q.trim().slice(0, 200);
  if (text) {
    // Quien no ve teléfonos tampoco encuentra un chat por su número.
    where.push(viewer.mask ? "(m.body LIKE ? ESCAPE '\\' OR m.media_name LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\')" : "(m.body LIKE ? ESCAPE '\\' OR m.media_name LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR c.phone LIKE ? ESCAPE '\\')");
    const l = likeArg(text);
    args.push(l, l, l, ...(viewer.mask ? [] : [l]));
  }
  if (before && /^\d{4}-\d{2}-\d{2}[ T][\d:.]+Z?$/.test(before)) {
    where.push('m.created_at < ?');
    args.push(before);
  }
  const rows = (await getDb()
    .prepare(
      `SELECT m.id, m.chat_id, m.direction, m.body, m.media_url, m.media_type, m.media_name, m.sender_name, m.created_at, c.name AS chat_name, c.phone AS chat_phone, c.kind AS chat_kind
       FROM groups_messages m JOIN groups_chats c ON c.id = m.chat_id AND c.user_id = m.user_id
       WHERE ${where.join(' AND ')}
       ORDER BY m.created_at DESC LIMIT ${SEARCH_KIND_PAGE + 1}`,
    )
    .all(...args)) as Array<{
    id: string;
    chat_id: string;
    direction: string;
    body: string;
    media_url: string;
    media_type: string;
    media_name: string;
    sender_name: string;
    created_at: string;
    chat_name: string;
    chat_phone: string;
    chat_kind: string;
  }>;
  const more = rows.length > SEARCH_KIND_PAGE;
  const items = rows.slice(0, SEARCH_KIND_PAGE).map((r): KindItem => {
    const body = (viewer.mask ? maskPhoneText(r.body ?? '') : r.body ?? '').slice(0, 500);
    const chatName = r.chat_name || (r.chat_phone ? `+${r.chat_phone}` : '');
    const media = kind === 'photos' || kind === 'videos';
    return {
      id: r.id,
      chatId: r.chat_id,
      chatName: maskChatName(viewer, chatName),
      group: r.chat_kind === 'group',
      fromMe: r.direction === 'out',
      senderName: r.chat_kind === 'group' && r.direction === 'in' ? maskChatName(viewer, r.sender_name ?? '') : '',
      body,
      name: r.media_name ?? '',
      // Lo que vive en el proveedor (meta:, bridge:, evo:) se sirve por /api/groups/media, como en la conversación.
      url: !media || !r.media_url ? '' : /^(meta|bridge|evo):/.test(r.media_url) ? `/api/groups/media/${r.id}` : r.media_url,
      video: kind === 'videos',
      ...(kind === 'links' ? { links: linksIn(body) } : {}),
      sentAt: r.created_at,
    };
  });
  return { items, more };
}
