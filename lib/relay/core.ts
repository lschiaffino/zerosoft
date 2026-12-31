/**
 * Relay: la capa para desarrolladores sobre lo que ya tiene Lines (números de WhatsApp, API v1, webhooks). Server-only.
 *
 * No hay tablas propias ni se escribe nada por pedido: lee groups_numbers, groups_messages y api_keys, y manda por el
 * mismo camino que la app (startChat + sendMessage de Lines).
 *
 * Permisos: un guest no entra. Dueños y admins manejan keys y webhooks. Una persona ve y usa solo los números que ve
 * en Lines (lib/groups-access.ts) y, de esos, solo los chats que puede abrir. Sin Lines, no ve ninguno.
 */
import { getDb } from '../db';
import type { SessionUser } from '../session';
import type { TeamRole } from '../teams';
import { userCanUseApp } from '../workspace';
import { GroupsError, listNumbers, sendMessage, type MessageDto } from '../groups';
import { canSeeNumber, chatAccessSql, groupsViewer, maskMessage, maskPhone, maskPhoneText, maskedChatName, type GroupsViewer } from '../groups-access';
import { startChat } from '../groups-new-chat';
import { ProviderError } from '../groups-provider';
import { mediaKind } from '../groups-rules';
import { RELAY_LOG_DAYS, RELAY_LOG_LIMIT, type RelayDirection } from './shared';

export { RELAY_DIRECTIONS, RELAY_LOG_DAYS, RELAY_LOG_LIMIT, type RelayDirection } from './shared';

export interface RelayActor {
  ws: string;
  person: string;
  role: TeamRole;
  /** Dueño o admin: maneja keys y webhooks. */
  admin: boolean;
  /** Tiene Lines en este workspace: sin Lines no hay números que ver ni desde donde mandar. */
  lines: boolean;
}

/** Quien pide, o null si no puede usar Relay (guest). */
export function relayActorOf(user: SessionUser): RelayActor | null {
  const role = (user.role ?? 'owner') as TeamRole;
  if (role === 'guest') return null;
  return {
    ws: user.id,
    person: user.actingUser?.id ?? user.id,
    role,
    admin: role === 'owner' || role === 'admin',
    lines: userCanUseApp(user, 'groups'),
  };
}

export function relayViewer(actor: RelayActor): Promise<GroupsViewer> {
  return groupsViewer(actor.ws, actor.person, actor.role);
}

// ---------- Números ----------

export interface RelayNumber {
  id: string;
  name: string;
  /** Con "+", o enmascarado para quien tiene los teléfonos ocultos. '' si todavía no se vinculó. */
  phone: string;
  provider: string;
  status: string;
}

/** Los números de Lines que esta persona ve. */
export async function listRelayNumbers(actor: RelayActor, viewer?: GroupsViewer): Promise<RelayNumber[]> {
  if (!actor.lines) return [];
  const v = viewer ?? (await relayViewer(actor));
  const rows = await listNumbers(actor.ws, v);
  return rows.map((n) => ({
    id: n.id,
    name: n.name,
    phone: n.phone ? (v.mask ? maskPhone(n.phone) : `+${n.phone}`) : '',
    provider: n.provider,
    status: n.status,
  }));
}

// ---------- Envío (API v1 y playground: el mismo camino) ----------

export interface RelaySendInput {
  from?: unknown;
  to?: unknown;
  body?: unknown;
}

export interface RelayApiResponse {
  status: number;
  json: { data: MessageDto } | { error: { code: string; message: string } };
}

const SEND_ERRORS: Record<string, string> = {
  invalid_input: 'from (a number id), to (a phone with country code) and body are required.',
  not_found: 'Number not found.',
  invalid_phone: 'to is not a valid phone number. Use the country code and 8 to 15 digits.',
  own_number: 'to is the same number that sends.',
  not_connected: 'This number is not connected to WhatsApp.',
  not_on_whatsapp: 'That phone is not on WhatsApp.',
  chat_no_access: 'A chat with that phone exists and this key cannot see it.',
  empty_message: 'The message is empty.',
  send_rate_limited: 'This number is sending too fast. Try again in a minute.',
};

const fail = (status: number, code: string, message?: string): RelayApiResponse => ({
  status,
  json: { error: { code, message: message ?? SEND_ERRORS[code.split(':')[0]] ?? 'Request failed.' } },
});

/**
 * Manda un texto desde un número de Lines a un teléfono: abre (o crea) el chat 1:1 y manda por el camino de siempre.
 * Devuelve el estado HTTP y el cuerpo tal como los responde POST /api/v1/groups/messages; el playground muestra eso
 * mismo. `personId` es quien manda (la persona de la key o de la sesión).
 */
export async function relaySend(viewer: GroupsViewer, personId: string, input: RelaySendInput): Promise<RelayApiResponse> {
  const from = typeof input.from === 'string' ? input.from.trim().slice(0, 100) : '';
  const to = typeof input.to === 'string' ? input.to.trim().slice(0, 40) : '';
  const body = typeof input.body === 'string' ? input.body.slice(0, 4096) : '';
  if (!from || !to || !body.trim()) return fail(400, 'invalid_input');
  // Un número que la persona no ve responde igual que uno que no existe.
  if (!(await canSeeNumber(viewer, from))) return fail(404, 'not_found');
  try {
    const chat = await startChat(viewer, { numberId: from, phone: to });
    const msg = await sendMessage(viewer.ws, personId, chat.id, { body, authorKind: 'api' });
    return { status: 201, json: { data: maskMessage(viewer, msg) } };
  } catch (err) {
    if (err instanceof GroupsError) return fail(err.status, err.code);
    if (err instanceof ProviderError) return fail(502, err.code, 'WhatsApp provider error.');
    throw err;
  }
}

// ---------- Registro de mensajes ----------


export interface RelayMessage {
  id: string;
  createdAt: string;
  direction: 'in' | 'out';
  numberId: string;
  numberName: string;
  /** Con quién es el chat (nombre, o el teléfono; enmascarado si corresponde). */
  contact: string;
  /** Cómo salió: 'api', 'person', 'agent', 'flow', 'broadcast', 'scheduled'. '' en los que entran. */
  source: string;
  status: string;
  error: string;
  /** Primeras letras del texto, o el tipo de adjunto. */
  preview: string;
  media: string;
}

interface LogRow {
  id: string;
  created_at: string;
  direction: 'in' | 'out';
  number_id: string;
  number_name: string | null;
  chat_name: string;
  chat_phone: string;
  provider_chat_id: string;
  author_kind: string;
  status: string;
  error: string;
  body: string;
  media_type: string;
}

/**
 * Los últimos mensajes que entraron y salieron por los números que la persona ve, de los chats que puede abrir.
 * Solo lectura sobre groups_messages (índice por workspace y fecha), acotado a los últimos días.
 */
export async function listRelayMessages(
  actor: RelayActor,
  opts: { numberId?: string; direction?: RelayDirection; limit?: number; now?: Date } = {},
): Promise<RelayMessage[]> {
  if (!actor.lines) return [];
  const viewer = await relayViewer(actor);
  const limit = Math.min(Math.max(1, opts.limit ?? RELAY_LOG_LIMIT), 100);
  const since = new Date((opts.now ?? new Date()).getTime() - RELAY_LOG_DAYS * 86_400_000).toISOString();
  const where = ['m.user_id = ?', 'm.created_at >= ?', 'c.user_id = ?'];
  const args: Array<string | number> = [actor.ws, since, actor.ws];
  if (opts.direction === 'in' || opts.direction === 'out') {
    where.push('m.direction = ?');
    args.push(opts.direction);
  } else {
    where.push("m.direction IN ('in', 'out')");
  }
  if (opts.numberId) {
    where.push('m.number_id = ?');
    args.push(opts.numberId.slice(0, 100));
  }
  const access = chatAccessSql(viewer, 'c');
  if (access) {
    where.push(access.sql);
    args.push(...access.args);
  }
  const rows = (await getDb()
    .prepare(
      `SELECT m.id, m.created_at, m.direction, m.number_id, n.name AS number_name, c.name AS chat_name, c.phone AS chat_phone,
              c.provider_chat_id, m.author_kind, m.status, m.error, m.body, m.media_type
       FROM groups_messages m
       JOIN groups_chats c ON c.id = m.chat_id
       LEFT JOIN groups_numbers n ON n.id = m.number_id
       WHERE ${where.join(' AND ')}
       ORDER BY m.created_at DESC LIMIT ?`,
    )
    .all(...args, limit)) as LogRow[];
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    direction: r.direction,
    numberId: r.number_id,
    numberName: r.number_name ?? '',
    // Un chat sin nombre de contacto puede llamarse como el teléfono ("+54 9 ..."): con teléfonos ocultos, también se enmascara.
    contact: viewer.mask
      ? maskPhoneText(maskedChatName(viewer, { name: r.chat_name, phone: r.chat_phone, provider_chat_id: r.provider_chat_id }))
      : maskedChatName(viewer, { name: r.chat_name, phone: r.chat_phone, provider_chat_id: r.provider_chat_id }),
    source: r.direction === 'out' ? r.author_kind || 'person' : '',
    status: r.status,
    error: r.error ?? '',
    preview: (r.body ?? '').replace(/\s+/g, ' ').trim().slice(0, 140),
    media: r.media_type ? mediaKind(r.media_type) : '',
  }));
}

// ---------- Cmd+K ----------

export interface RelaySearchHit {
  id: string;
  label: string;
  meta: string;
  href: string;
}

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** API keys por nombre y webhooks de WhatsApp por URL. Solo para quien los maneja (dueños y admins). */
export async function searchRelay(actor: RelayActor, q: string): Promise<RelaySearchHit[]> {
  const term = q.trim();
  if (!actor.admin || term.length < 2) return [];
  const db = getDb();
  const [keys, hooks] = await Promise.all([
    db
      .prepare(`SELECT id, name, prefix FROM api_keys WHERE user_id = ? AND revoked = 0 AND name LIKE ? ESCAPE '\\' ORDER BY created_at DESC LIMIT 5`)
      .all(actor.ws, like(term)) as Promise<Array<{ id: string; name: string; prefix: string }>>,
    db
      .prepare(`SELECT id, url FROM webhooks WHERE user_id = ? AND scope = '' AND events LIKE '%"groups.%' AND url LIKE ? ESCAPE '\\' ORDER BY created_at DESC LIMIT 5`)
      .all(actor.ws, like(term)) as Promise<Array<{ id: string; url: string }>>,
  ]);
  return [
    ...keys.map((k) => ({ id: `key-${k.id}`, label: k.name, meta: `${k.prefix}…`, href: '/app/relay/keys' })),
    ...hooks.map((h) => ({ id: `hook-${h.id}`, label: h.url, meta: 'Webhook', href: '/app/relay/webhooks' })),
  ];
}
