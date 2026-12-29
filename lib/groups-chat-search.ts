/**
 * Lines: buscar mensajes dentro de un chat (la lupa de la cabecera, como en
 * WhatsApp Web). Busca en el texto, el nombre del archivo y las notas internas
 * del chat y de sus filas hermanas en otras líneas (lib/groups-same-chat.ts,
 * ya filtradas por acceso), del más nuevo al más viejo. Cada resultado trae el
 * fragmento con lo encontrado marcado (HIT_START/HIT_END, como Inbox) y las
 * menciones con nombre; los teléfonos van ocultos para quien no los ve.
 * Server-only.
 */
import { getDb } from './db';
import { toMessageDto, type MessageDto, type MessageRow } from './groups';
import { withLinesMentions } from './groups-wa-names';
import { maskMessage, type GroupsViewer } from './groups-access';
import { maskPhone, maskPhoneText } from './groups-mask';
import { HIT_START, HIT_END, markSnippet } from './inbox/message-search';
import { dedupeLineMessages } from './same-chat';

export interface ChatSearchHit {
  id: string;
  /** El chat (la línea) donde está el mensaje. */
  chatId: string;
  sentAt: string;
  fromMe: boolean;
  /** Quién lo escribió ('' en los propios). */
  senderName: string;
  note: boolean;
  /** Texto alrededor de lo encontrado, con lo encontrado entre HIT_START y HIT_END. */
  snippet: string;
}

/** Palabras de la búsqueda (como mucho 8), sin comillas. */
export function chatSearchTerms(raw: string): string[] {
  return raw
    .slice(0, 200)
    .replace(/["“”]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean)
    .slice(0, 8);
}

/** Minúsculas y sin tildes, como el índice de la búsqueda de la lista ("Crédito" → "credito", "Ñ" → "n"). */
export function foldSearch(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase();
}

/**
 * Patrón LIKE grueso para una palabra: cada letra que puede llevar tilde o
 * cambiar de mayúscula fuera de ASCII pasa a ser "_" (un carácter cualquiera),
 * así "credito" deja pasar "crédito" y "CRÉDITO". Encuentra de más a propósito:
 * `matchesTerms` después se queda solo con lo que coincide de verdad.
 */
export function looseLike(term: string): string {
  let out = '';
  for (const ch of term.normalize('NFC')) {
    if (/[aeiouycnAEIOUYCN]/.test(ch) || (ch.charCodeAt(0) > 127 && /\p{L}/u.test(ch))) out += '_';
    else out += ch.replace(/[\\%_]/g, (c) => `\\${c}`);
  }
  return `%${out}%`;
}

/** ¿Tiene el mensaje (texto o nombre del archivo) todas las palabras, sin importar tildes ni mayúsculas? */
export function matchesTerms(body: string | null | undefined, mediaName: string | null | undefined, terms: string[]): boolean {
  const b = foldSearch(body || '');
  const n = foldSearch(mediaName || '');
  return terms.every((t) => {
    const f = foldSearch(t);
    return b.includes(f) || n.includes(f);
  });
}

/** Vueltas como mucho por página (el filtro grueso casi nunca deja pasar de más; cada vuelta lee la página y 20 filas extra). */
const ROUNDS = 8;

/** "@<dígitos>" → "@Nombre" (o el teléfono oculto) con las menciones del mensaje. */
function namedMentions(m: MessageDto, mask: boolean): string {
  const names = m.mentionNames;
  if (!names || !m.body.includes('@')) return m.body;
  return m.body.replace(/@(\d{5,20})(?!\d)/g, (all, digits: string) => {
    const t = names[digits];
    if (!t) return all;
    if (t.name) return `@${t.name}`;
    return `@${mask ? maskPhone(t.phone || digits) : `+${t.phone || digits}`}`;
  });
}

/**
 * Mensajes de `chatIds` (el chat abierto primero) que tienen todas las palabras. `before` pagina: la fecha del
 * último resultado de la página anterior.
 */
export async function searchChatMessages(
  ws: string,
  viewer: GroupsViewer | null | undefined,
  chatIds: string[],
  raw: string,
  opts: { before?: string; limit?: number } = {},
): Promise<{ hits: ChatSearchHit[]; more: boolean }> {
  const terms = chatSearchTerms(raw);
  const ids = [...new Set(chatIds.filter(Boolean))].slice(0, 20);
  if (!terms.length || !ids.length) return { hits: [], more: false };
  const limit = Math.min(Math.max(opts.limit ?? 30, 1), 60);
  const where = [`m.chat_id IN (${ids.map(() => '?').join(',')})`, 'm.user_id = ?', "m.direction != 'system'", 'm.deleted_at IS NULL'];
  const args: Array<string | number> = [...ids, ws];
  // Lo que quien busca borró para sí ("Borrar para mí") no aparece.
  if (viewer?.me) {
    where.push('NOT EXISTS (SELECT 1 FROM groups_message_hidden h WHERE h.member_id = ? AND h.message_id = m.id)');
    args.push(viewer.me);
  }
  const before = opts.before && !Number.isNaN(Date.parse(opts.before)) ? opts.before : null;
  if (before) {
    where.push('m.created_at < ?');
    args.push(before);
  }
  // Lo mismo, pero buscando en la transcripción de los audios (como Inbox).
  const audioWhere = [...where];
  const audioArgs = [...args];
  for (const t of terms) {
    const p = looseLike(t);
    where.push("(m.body LIKE ? ESCAPE '\\' OR m.media_name LIKE ? ESCAPE '\\')");
    args.push(p, p);
    audioWhere.push("x.text LIKE ? ESCAPE '\\'");
    audioArgs.push(p);
  }
  // LIKE de SQLite no sabe de tildes: el patrón grueso trae candidatos y acá se
  // queda lo que coincide sin tildes ni mayúsculas, por vueltas hasta llenar la página.
  const batch = limit + 21;
  const rows: MessageRow[] = [];
  let cursor: { at: string; rowid: number } | null = null;
  // Si se acaban las vueltas con filas por leer, hay más (se sigue desde el último resultado).
  let unread = false;
  for (let round = 0; round < ROUNDS && rows.length <= limit; round++) {
    const read: Array<MessageRow & { rowid: number }> = (await getDb()
      .prepare(
        `SELECT m.*, m.rowid AS rowid FROM groups_messages m WHERE ${[...where, ...(cursor ? ['(m.created_at < ? OR (m.created_at = ? AND m.rowid < ?))'] : [])].join(' AND ')}
         ORDER BY m.created_at DESC, m.rowid DESC LIMIT ?`,
      )
      .all(...args, ...(cursor ? [cursor.at, cursor.at, cursor.rowid] : []), batch)) as Array<MessageRow & { rowid: number }>;
    for (const r of read) if (rows.length <= limit && matchesTerms(r.body, r.media_name, terms)) rows.push(r);
    unread = read.length === batch;
    if (!unread) break;
    const last = read[read.length - 1];
    cursor = { at: last.created_at, rowid: last.rowid };
  }
  // Audios transcriptos (lib/groups-transcript.ts): pocos por chat, alcanza con una lectura.
  const transcripts = new Map<string, string>();
  const audios = (await getDb()
    .prepare(
      `SELECT m.*, m.rowid AS rowid, x.text AS transcript FROM wa_transcripts x JOIN groups_messages m ON m.id = x.message_id
       WHERE x.scope = 'lines' AND x.owner_id = m.user_id AND x.status = 'done' AND ${audioWhere.join(' AND ')}
       ORDER BY m.created_at DESC, m.rowid DESC LIMIT ?`,
    )
    .all(...audioArgs, batch)
    .catch(() => [])) as Array<MessageRow & { rowid: number; transcript: string }>;
  const seen = new Set(rows.map((r) => r.id));
  for (const a of audios) {
    if (seen.has(a.id) || !matchesTerms(a.transcript, null, terms)) continue;
    transcripts.set(a.id, a.transcript);
    rows.push(a);
  }
  if (transcripts.size) rows.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  const page = rows.slice(0, limit);
  // Varias líneas en el mismo grupo reciben el mismo mensaje: queda uno (el propio, si hay).
  const kept =
    ids.length > 1
      ? dedupeLineMessages(
          page,
          (m) => (m.direction === 'in' || m.direction === 'out' ? m.provider_message_id : null),
          (m) => m.direction === 'out',
        )
      : page;
  const dtos = kept.map((r) => toMessageDto(r));
  for (const cid of ids) {
    const own = kept.filter((r) => r.chat_id === cid);
    if (own.length) await withLinesMentions(own[0].number_id, dtos.filter((m) => m.chatId === cid), cid).catch(() => null);
  }
  const mask = Boolean(viewer?.mask);
  const hits = dtos.map((raw): ChatSearchHit => {
    const m = maskMessage(viewer, raw);
    const heard = transcripts.get(m.id);
    const text = heard ?? (namedMentions(m, mask) || m.media?.name || '');
    const snippet = `${heard !== undefined ? '🎤 ' : ''}${markSnippet(mask ? maskPhoneText(text) : text, terms)}`.slice(0, 400);
    const who = m.direction === 'in' ? m.senderName || (m.senderPhone ? (mask ? maskPhone(m.senderPhone) : `+${m.senderPhone}`) : '') : '';
    const sender = mask ? maskPhoneText(who) : who;
    return { id: m.id, chatId: m.chatId, sentAt: m.createdAt, fromMe: m.direction === 'out' || m.direction === 'note', senderName: sender, note: m.direction === 'note', snippet };
  });
  return { hits, more: rows.length > limit || (unread && hits.length > 0) };
}

export { HIT_START, HIT_END };
