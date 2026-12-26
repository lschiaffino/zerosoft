/**
 * Lines: la ficha de una persona de un grupo (al tocar la foto o el nombre de
 * quien escribió, o a un miembro de la lista), como "Info del contacto" de
 * WhatsApp, y lo compartido en un chat 1:1 (fotos, documentos, links y
 * destacados) para esa ficha. La persona se pide por teléfono o por un
 * mensaje suyo del grupo: quien mira con los teléfonos ocultos nunca recibe
 * el número. Server-only.
 */
import { getDb } from './db';
import { phoneDigits } from './groups-provider';
import { GroupsError, getMessageRow, type ChatRow, type NumberRow, type Reaction } from './groups';
import { canSeeChat, maskPhone, maskPhoneText, type GroupsViewer } from './groups-access';
import { lineLabel, lineLabelText } from './line-label';
import { blockProvider } from './groups-block';
import { displayName, lookupContacts, type ContactRow } from './wa-contacts';
import type { PersonRole, WaPersonCard } from './wa-person';
import { reactorName, reactorPhone, type WaReactor } from './wa-reactions';

/** El teléfono de la persona: el pedido o el de quien mandó el mensaje (del mismo grupo). */
export async function personPhone(ws: string, groupId: string, input: { phone?: string | null; messageId?: string | null; card?: number | null }): Promise<string> {
  // Una tarjeta de contacto (vCard) de un mensaje del chat (de quien sea): su primer teléfono (el de WhatsApp).
  if (input.messageId && typeof input.card === 'number') {
    const m = await getMessageRow(ws, input.messageId);
    if (!m || m.chat_id !== groupId) throw new GroupsError('not_found', 404);
    let cards: Array<{ phones?: unknown }> = [];
    try {
      const meta = JSON.parse(m.meta || '{}') as { contacts?: Array<{ phones?: unknown }> };
      cards = Array.isArray(meta.contacts) ? meta.contacts : [];
    } catch {
      cards = [];
    }
    const phones = cards[input.card]?.phones;
    const phone = phoneDigits(Array.isArray(phones) ? String(phones[0] ?? '') : '');
    if (!/^\d{8,15}$/.test(phone)) throw new GroupsError('not_found', 404);
    return phone;
  }
  if (input.messageId) {
    const m = await getMessageRow(ws, input.messageId);
    if (!m || m.chat_id !== groupId || m.direction !== 'in') throw new GroupsError('not_found', 404);
    const phone = phoneDigits(m.sender_phone);
    if (!phone) throw new GroupsError('not_found', 404);
    return phone;
  }
  const phone = phoneDigits(input.phone ?? '');
  if (!/^\d{8,15}$/.test(phone)) throw new GroupsError('invalid_phone');
  return phone;
}

/** El chat 1:1 de la línea con ese teléfono (por teléfono o por su lid). */
async function dmFor(numberId: string, phone: string, contact: ContactRow | undefined): Promise<ChatRow | null> {
  const ids = [`${phone}@s.whatsapp.net`, `${phone}@c.us`, phone, ...(contact?.lid ? [`${contact.lid}@lid`] : [])];
  const row = (await getDb()
    .prepare(
      `SELECT * FROM groups_chats WHERE number_id = ? AND kind = 'dm' AND (phone = ? OR provider_chat_id IN (${ids.map(() => '?').join(',')}))
       ORDER BY (last_message_at IS NULL), last_message_at DESC LIMIT 1`,
    )
    .get(numberId, phone, ...ids)) as ChatRow | undefined;
  return row ?? null;
}

export async function personCard(viewer: GroupsViewer, groupId: string, phone: string): Promise<WaPersonCard & { masked?: boolean }> {
  const db = getDb();
  const ws = viewer.ws;
  const group = (await db.prepare("SELECT * FROM groups_chats WHERE id = ? AND user_id = ? AND kind = 'group'").get(groupId, ws)) as ChatRow | undefined;
  if (!group) throw new GroupsError('not_found', 404);
  const number = (await db.prepare('SELECT * FROM groups_numbers WHERE id = ? AND user_id = ?').get(group.number_id, ws)) as NumberRow | undefined;
  if (!number) throw new GroupsError('not_found', 404);
  const member = (await db.prepare('SELECT name, role FROM groups_members WHERE chat_id = ? AND phone = ?').get(group.id, phone)) as
    | { name: string; role: PersonRole }
    | undefined;
  const contact = (await lookupContacts({ app: 'lines', accountId: number.id }, [phone]).catch(() => new Map<string, ContactRow>())).get(phone);
  const found = await dmFor(number.id, phone, contact);
  // Un chat 1:1 que esta persona no ve no se muestra (ni su contenido).
  const dm = found && (await canSeeChat(viewer, found.id)) ? found : null;
  const sent = (await db
    .prepare("SELECT sender_name FROM groups_messages WHERE chat_id = ? AND direction = 'in' AND sender_phone = ? AND sender_name <> '' ORDER BY created_at DESC LIMIT 1")
    .get(group.id, phone)) as { sender_name: string } | undefined;
  const counts = dm
    ? ((await db
        .prepare(
          `SELECT
             SUM(CASE WHEN deleted_at IS NULL AND (media_type LIKE 'image/%' OR media_type LIKE 'video/%') AND COALESCE(json_extract(CASE WHEN json_valid(meta) THEN meta END, '$.media.kind'), '') <> 'sticker' THEN 1 ELSE 0 END) AS media,
             SUM(CASE WHEN deleted_at IS NULL AND media_type <> '' AND media_type NOT LIKE 'image/%' AND media_type NOT LIKE 'video/%' AND media_type NOT LIKE 'audio/%' THEN 1 ELSE 0 END) AS docs,
             SUM(CASE WHEN deleted_at IS NULL AND (body LIKE '%http://%' OR body LIKE '%https://%') THEN 1 ELSE 0 END) AS links,
             SUM(CASE WHEN json_valid(meta) AND json_extract(meta, '$.starred') = 1 THEN 1 ELSE 0 END) AS starred
           FROM groups_messages WHERE chat_id = ? AND user_id = ? AND direction IN ('in', 'out')`,
        )
        .get(dm.id, ws)) as { media: number | null; docs: number | null; links: number | null; starred: number | null } | undefined)
    : undefined;
  // Grupos en común: los otros grupos de la línea donde está (y que esta persona ve).
  const common = (await db
    .prepare(
      `SELECT c.id, c.name, c.picture_url FROM groups_members m JOIN groups_chats c ON c.id = m.chat_id
       WHERE c.number_id = ? AND c.user_id = ? AND c.kind = 'group' AND c.left_at IS NULL AND m.phone = ? AND c.id <> ?
       ORDER BY COALESCE(c.last_message_at, c.created_at) DESC LIMIT 30`,
    )
    .all(number.id, ws, phone, group.id)) as Array<{ id: string; name: string; picture_url: string | null }>;
  const visible = [];
  for (const g of common) if (await canSeeChat(viewer, g.id)) visible.push({ id: g.id, name: g.name, picture: g.picture_url ?? '' });
  const me = !!number.phone && number.phone === phone;
  const name = me ? lineLabel(number, { mask: viewer.mask }).name || number.name : member?.name || (dm?.name && dm.name !== phone ? dm.name : '') || displayName(contact) || sent?.sender_name || '';
  return {
    phone: viewer.mask ? maskPhone(phone) : phone,
    ...(viewer.mask ? { masked: true } : {}),
    name,
    about: contact?.about ?? '',
    picture: contact?.picture || dm?.picture_url || '',
    role: member?.role ?? null,
    me,
    dm: dm ? { id: dm.id, muted: Boolean(dm.muted_until && dm.muted_until > new Date().toISOString()), blocked: Boolean(dm.blocked_at) } : null,
    shared: { media: Number(counts?.media ?? 0), docs: Number(counts?.docs ?? 0), links: Number(counts?.links ?? 0), starred: Number(counts?.starred ?? 0) },
    commonGroups: visible,
    // Bloquear: su chat 1:1, no uno mismo, y una línea conectada cuyo proveedor bloquea (Evolution).
    canBlock: !!dm && !me && !!blockProvider(number),
  };
}

export type SharedKind = 'media' | 'docs' | 'links' | 'starred' | 'notes';

export interface SharedItem {
  id: string;
  kind: SharedKind;
  url: string;
  mime: string;
  name: string;
  body: string;
  sentAt: string;
  fromMe: boolean;
  senderName: string;
  urls?: string[];
  /** Notas internas: quién de la cuenta la escribió (id de la persona; la pantalla pone el nombre). */
  authorId?: string | null;
  /** Notas internas de un chat que está en varias líneas: el nombre de la línea donde se escribió. */
  line?: string;
}

const URL_RE = /\bhttps?:\/\/[^\s<>"']+/gi;

/** Lo compartido en un chat (fotos y videos, documentos, links o destacados), lo más nuevo primero. */
export async function sharedContent(viewer: GroupsViewer, chatId: string, kind: SharedKind): Promise<SharedItem[]> {
  if (!(await canSeeChat(viewer, chatId))) throw new GroupsError('not_found', 404);
  // Notas internas del chat (las ve quien ve el chat, como en la conversación): las últimas primero. Un chat que
  // está en varias líneas junta las notas de todas las que quien mira ve (como la conversación), cada una con su línea.
  if (kind === 'notes') {
    const db = getDb();
    const chat = (await db.prepare('SELECT id, kind, phone, provider_chat_id FROM groups_chats WHERE id = ? AND user_id = ?').get(chatId, viewer.ws)) as
      | { id: string; kind: string; phone: string; provider_chat_id: string }
      | undefined;
    if (!chat) throw new GroupsError('not_found', 404);
    const { sameChatIds } = await import('./groups-same-chat');
    const ids = await sameChatIds(viewer.ws, viewer, chat);
    const notes = (await db
      .prepare(
        `SELECT m.id, m.body, m.author_id, m.created_at, n.name AS line_name, n.phone AS line_phone FROM groups_messages m
         JOIN groups_chats c ON c.id = m.chat_id AND c.user_id = m.user_id
         LEFT JOIN groups_numbers n ON n.id = c.number_id AND n.user_id = c.user_id
         WHERE m.chat_id IN (${ids.map(() => '?').join(',')}) AND m.user_id = ? AND m.direction = 'note' AND m.deleted_at IS NULL
         ORDER BY m.created_at DESC LIMIT 100`,
      )
      .all(...ids, viewer.ws)) as Array<{ id: string; body: string; author_id: string | null; created_at: string; line_name: string | null; line_phone: string | null }>;
    const many = ids.length > 1;
    return notes.map((r) => ({
      id: r.id,
      kind,
      url: '',
      mime: '',
      name: '',
      // Con los teléfonos ocultos, la nota tampoco los muestra (como en la conversación).
      body: (viewer.mask ? maskPhoneText(r.body) : r.body).slice(0, 2000),
      sentAt: r.created_at,
      fromMe: false,
      senderName: '',
      authorId: r.author_id,
      // El número de la línea se muestra como en el selector "Responder desde" (oculto para quien no ve teléfonos).
      ...(many ? { line: lineLabelText({ name: r.line_name, phone: r.line_phone, status: 'connected' }, undefined, { mask: viewer.mask }) } : {}),
    }));
  }
  const where =
    kind === 'media'
      ? "deleted_at IS NULL AND (media_type LIKE 'image/%' OR media_type LIKE 'video/%') AND COALESCE(json_extract(CASE WHEN json_valid(meta) THEN meta END, '$.media.kind'), '') <> 'sticker'"
      : kind === 'docs'
        ? "deleted_at IS NULL AND media_type <> '' AND media_type NOT LIKE 'image/%' AND media_type NOT LIKE 'video/%' AND media_type NOT LIKE 'audio/%'"
        : kind === 'links'
          ? "deleted_at IS NULL AND (body LIKE '%http://%' OR body LIKE '%https://%')"
          : "json_valid(meta) AND json_extract(meta, '$.starred') = 1";
  const rows = (await getDb()
    .prepare(
      `SELECT id, direction, body, media_url, media_type, media_name, sender_name, created_at FROM groups_messages
       WHERE chat_id = ? AND user_id = ? AND direction IN ('in', 'out') AND ${where} ORDER BY created_at DESC LIMIT 120`,
    )
    .all(chatId, viewer.ws)) as Array<{ id: string; direction: string; body: string; media_url: string; media_type: string; media_name: string; sender_name: string; created_at: string }>;
  return rows.map((r) => ({
    id: r.id,
    kind,
    url: !r.media_url ? '' : /^(meta|bridge|evo):/.test(r.media_url) ? `/api/groups/media/${r.id}` : r.media_url,
    mime: r.media_type,
    name: r.media_name,
    body: r.body.slice(0, 500),
    sentAt: r.created_at,
    fromMe: r.direction === 'out',
    senderName: r.sender_name,
    ...(kind === 'links' ? { urls: [...new Set(r.body.match(URL_RE) ?? [])].map((u) => u.replace(/[).,;:!?]+$/, '')).slice(0, 5) } : {}),
  }));
}

/**
 * Quién reaccionó a uno o más mensajes del chat (un álbum son varios), para el
 * cuadro de reacciones: nombre de la libreta o de perfil, foto y teléfono. Quien
 * mira con los teléfonos ocultos recibe el número enmascarado, como en la ficha.
 */
export async function reactionDetails(viewer: GroupsViewer, chatId: string, messageIds: string[]): Promise<WaReactor[]> {
  const db = getDb();
  if (!(await canSeeChat(viewer, chatId))) throw new GroupsError('not_found', 404);
  const chat = (await db.prepare('SELECT * FROM groups_chats WHERE id = ? AND user_id = ?').get(chatId, viewer.ws)) as ChatRow | undefined;
  if (!chat) throw new GroupsError('not_found', 404);
  const ids = [...new Set(messageIds.filter((x) => typeof x === 'string' && x))].slice(0, 30);
  if (!ids.length) return [];
  const rows = (await db
    .prepare(`SELECT id, reactions FROM groups_messages WHERE chat_id = ? AND user_id = ? AND id IN (${ids.map(() => '?').join(',')})`)
    .all(chat.id, viewer.ws, ...ids)) as Array<{ id: string; reactions: string | null }>;
  const list = rows.flatMap((r) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(r.reactions || '[]');
    } catch {
      parsed = [];
    }
    return (Array.isArray(parsed) ? (parsed as Reaction[]) : [])
      .filter((x) => x && typeof x.emoji === 'string' && x.emoji && typeof x.by === 'string')
      .map((x) => ({ ...x, messageId: r.id }));
  });
  const digitsOf = (by: string) => by.replace(/@.*$/, '').replace(/\D/g, '');
  const keys = [...new Set(list.filter((r) => !r.fromMe).map((r) => digitsOf(r.by)).filter(Boolean))];
  const people = await linesPeople(viewer, chat, keys);
  return list.map((r): WaReactor => {
    const base = { messageId: r.messageId, emoji: r.emoji, ...(r.at ? { at: r.at } : {}) };
    if (r.fromMe) return { ...base, me: true, name: '', pushName: false, phone: '', picture: '' };
    const p = people.get(digitsOf(r.by)) ?? { name: '', pushName: false, phone: '', picture: '' };
    return { ...base, me: false, ...p };
  });
}

/** Una persona del chat como la muestran los cuadros de reacciones y de Info del mensaje. */
export interface LinesPersonLite {
  name: string;
  pushName: boolean;
  phone: string;
  masked?: true;
  picture: string;
}

/**
 * Nombre, teléfono (enmascarado si quien mira no ve teléfonos) y foto de
 * personas de un chat de Lines, por los dígitos de su teléfono o de su lid:
 * la libreta de la línea, el nombre en el grupo y el que usaron al escribir.
 * `lids`: claves que se sabe que son lids (sin teléfono en la libreta, no se muestran como teléfono).
 */
export async function linesPeople(viewer: GroupsViewer, chat: ChatRow, keys: string[], lids?: ReadonlySet<string>): Promise<Map<string, LinesPersonLite>> {
  const db = getDb();
  const out = new Map<string, LinesPersonLite>();
  const uniq = [...new Set(keys.filter(Boolean))].slice(0, 2000);
  if (!uniq.length) return out;
  const contacts = await lookupContacts({ app: 'lines', accountId: chat.number_id }, uniq).catch(() => new Map<string, ContactRow>());
  const memberName = new Map<string, string>();
  const sentName = new Map<string, string>();
  for (let i = 0; i < uniq.length; i += 200) {
    const chunk = uniq.slice(i, i + 200);
    const marks = chunk.map(() => '?').join(',');
    const members = (await db.prepare(`SELECT phone, name FROM groups_members WHERE chat_id = ? AND phone IN (${marks})`).all(chat.id, ...chunk)) as Array<{ phone: string; name: string }>;
    for (const m of members) memberName.set(m.phone, m.name);
    const sent = (await db
      .prepare(
        `SELECT sender_phone, MAX(sender_name) AS sender_name FROM groups_messages
         WHERE chat_id = ? AND direction = 'in' AND sender_name <> '' AND sender_phone IN (${marks}) GROUP BY sender_phone`,
      )
      .all(chat.id, ...chunk)) as Array<{ sender_phone: string; sender_name: string }>;
    for (const m of sent) sentName.set(m.sender_phone, m.sender_name);
  }
  const dm = chat.kind === 'dm';
  for (const key of uniq) {
    const c = contacts.get(key);
    // Un lid que la libreta conoce: su teléfono. Uno que no conoce no es un teléfono.
    const digits = c?.phone || ((c && c.lid === key) || lids?.has(key) ? '' : key);
    // En un 1:1, el nombre del chat (si no es el número) es el de la persona.
    const chatName = dm && chat.name && chat.name.replace(/\D/g, '') !== digits ? chat.name : '';
    const { name, pushName } = reactorName({ saved: [c?.saved_name, chatName], push: [c?.push_name, memberName.get(key), sentName.get(key)] });
    out.set(key, { name, pushName, ...reactorPhone(digits, viewer.mask), picture: c?.picture || (dm ? (chat.picture_url ?? '') : '') });
  }
  return out;
}
