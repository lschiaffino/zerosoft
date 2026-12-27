import { getDb } from './db';
import { chatAccessSql, maskChatName, maskPhoneText, type GroupsViewer } from './groups-access';

/** Cuántos chats trae la vista Enviados (lo más nuevo primero). */
export const SENT_LIMIT = 200;

/** Un chat donde quien mira escribió: su último mensaje y si el chat espera respuesta del contacto. */
export type SentChat = {
  chatId: string;
  name: string;
  group: boolean;
  /** Cuándo mandó quien mira su último mensaje en este chat. */
  lastSentAt: string;
  /** El texto de ese mensaje (o el nombre del archivo), corto. */
  lastSentText: string;
  lastSentMedia: string;
  /** 1:1 donde el último mensaje (de cualquiera del equipo o del contacto) es de la línea: espera respuesta. */
  awaitingReply: boolean;
};

/**
 * Lines, la vista Enviados (la contraparte de Enviados de Inbox, como en Superhuman y Gmail): los chats donde quien
 * mira escribió desde zerosoft (a mano o programado; no los envíos masivos, la IA ni lo mandado desde el teléfono), del
 * último mensaje suyo al más viejo. Solo los chats que ve (líneas restringidas, acceso por etiqueta), sin los
 * eliminados de Lines ni los mensajes borrados para todos. Con los teléfonos ocultos, nombre y texto enmascarados.
 */
export async function sentChats(viewer: GroupsViewer): Promise<SentChat[]> {
  const access = chatAccessSql(viewer);
  const rows = (await getDb()
    .prepare(
      `SELECT c.id, c.name, c.kind, s.at,
         (SELECT x.body || char(31) || x.media_type || char(31) || x.media_name FROM groups_messages x
           WHERE x.chat_id = c.id AND x.direction = 'out' AND x.author_id = ? AND x.created_at = s.at AND x.deleted_at IS NULL LIMIT 1) AS last_text,
         (SELECT y.direction FROM groups_messages y
           WHERE y.chat_id = c.id AND y.direction IN ('in', 'out') AND y.deleted_at IS NULL ORDER BY y.created_at DESC LIMIT 1) AS last_dir
       FROM (SELECT m.chat_id, MAX(m.created_at) AS at FROM groups_messages m
              WHERE m.user_id = ? AND m.direction = 'out' AND m.author_id = ? AND m.author_kind IN ('person', 'scheduled') AND m.deleted_at IS NULL
              GROUP BY m.chat_id) s
       JOIN groups_chats c ON c.id = s.chat_id AND c.user_id = ?
       WHERE c.hidden_at IS NULL ${access ? `AND ${access.sql}` : ''}
       ORDER BY s.at DESC LIMIT ${SENT_LIMIT}`,
    )
    .all(viewer.me, viewer.ws, viewer.me, viewer.ws, ...(access?.args ?? []))) as Array<{
    id: string;
    name: string;
    kind: string;
    at: string;
    last_text: string | null;
    last_dir: string | null;
  }>;
  return rows.map((r) => {
    const [body = '', media = '', file = ''] = (r.last_text ?? '').split('\u001f');
    const text = (body || file).slice(0, 200);
    return {
      chatId: r.id,
      name: maskChatName(viewer, r.name),
      group: r.kind === 'group',
      lastSentAt: r.at,
      lastSentText: viewer.mask ? maskPhoneText(text) : text,
      lastSentMedia: media,
      awaitingReply: r.kind !== 'group' && r.last_dir === 'out',
    };
  });
}
