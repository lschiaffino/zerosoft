/**
 * Lines: los contactos bloqueados de una línea, como Ajustes › Privacidad › Contactos bloqueados de WhatsApp.
 * La lista sale de los chats 1:1 marcados (`blocked_at`, lib/groups-block.ts): WhatsApp no le pasa su lista a los
 * dispositivos vinculados, así que lo que se ve es lo bloqueado desde zerosoft. "Agregar" busca entre los chats 1:1
 * de la línea que todavía no están bloqueados. Respeta lo que ve cada persona (acceso por etiqueta) y los teléfonos
 * ocultos. Server-only.
 */
import { getDb } from './db';
import { chatAccessSql, type GroupsViewer } from './groups-access';
import { chatDisplayName, type ChatRow } from './groups';
import { maskPhone } from './groups-mask';

export interface BlockedContactDto {
  /** El chat 1:1 (para desbloquear o abrirlo). */
  id: string;
  name: string;
  /** Sin "+"; vacío si no se sabe. Oculto ("+54 ••• 00") para quien no ve teléfonos. */
  phone: string;
  /** Cuándo se bloqueó; null en los candidatos. */
  blockedAt: string | null;
}

/** Tope de la lista (WhatsApp no pagina la suya) y de los candidatos de "Agregar". */
export const BLOCKED_MAX = 500;
export const CANDIDATES_MAX = 30;

type Row = Pick<ChatRow, 'id' | 'name' | 'phone' | 'provider_chat_id' | 'blocked_at'>;

function dto(viewer: GroupsViewer, row: Row, locale: string): BlockedContactDto {
  const name = chatDisplayName(row, locale);
  if (!viewer.mask) return { id: row.id, name, phone: row.phone || '', blockedAt: row.blocked_at ?? null };
  const masked = row.phone ? maskPhone(row.phone) : '';
  return { id: row.id, name: row.phone && name === `+${row.phone}` ? masked : name, phone: masked.replace(/^\+/, ''), blockedAt: row.blocked_at ?? null };
}

/** Los chats 1:1 bloqueados de la línea, el último bloqueado primero. */
export async function listBlocked(viewer: GroupsViewer, numberId: string, locale = 'en'): Promise<BlockedContactDto[]> {
  const access = chatAccessSql(viewer);
  const rows = (await getDb()
    .prepare(
      `SELECT c.id, c.name, c.phone, c.provider_chat_id, c.blocked_at FROM groups_chats c
        WHERE c.user_id = ? AND c.number_id = ? AND c.kind = 'dm' AND c.blocked_at IS NOT NULL${access ? ` AND ${access.sql}` : ''}
        ORDER BY c.blocked_at DESC, c.id LIMIT ${BLOCKED_MAX}`,
    )
    .all(viewer.ws, numberId, ...(access?.args ?? []))) as Row[];
  return rows.map((r) => dto(viewer, r, locale));
}

/** Escapa % y _ para LIKE ... ESCAPE '\'. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * "Agregar contacto bloqueado": chats 1:1 de la línea sin bloquear que coinciden con `q` en el nombre o, para quien
 * ve teléfonos, en el número. Sin `q`, los que tuvieron mensajes más recientes.
 */
export async function blockCandidates(viewer: GroupsViewer, numberId: string, q: string, locale = 'en'): Promise<BlockedContactDto[]> {
  const access = chatAccessSql(viewer);
  const term = q.trim().slice(0, 100);
  const digits = term.replace(/\D/g, '');
  const where: string[] = [];
  const args: string[] = [];
  if (term) {
    const or = [`c.name LIKE ? ESCAPE '\\'`];
    args.push(`%${likeEscape(term)}%`);
    // Con los teléfonos ocultos no se busca por número: el resultado diría qué número es.
    if (digits.length >= 3 && !viewer.mask) {
      or.push(`c.phone LIKE ? ESCAPE '\\'`);
      args.push(`%${likeEscape(digits)}%`);
    }
    where.push(`(${or.join(' OR ')})`);
  }
  const rows = (await getDb()
    .prepare(
      `SELECT c.id, c.name, c.phone, c.provider_chat_id, c.blocked_at FROM groups_chats c
        WHERE c.user_id = ? AND c.number_id = ? AND c.kind = 'dm' AND c.blocked_at IS NULL AND c.hidden_at IS NULL
          ${where.length ? `AND ${where.join(' AND ')}` : ''}${access ? ` AND ${access.sql}` : ''}
        ORDER BY (c.last_message_at IS NULL), c.last_message_at DESC, c.id LIMIT ${CANDIDATES_MAX}`,
    )
    .all(viewer.ws, numberId, ...args, ...(access?.args ?? []))) as Row[];
  return rows.map((r) => dto(viewer, r, locale));
}

/** ¿El chat es un 1:1 de esa línea que la persona ve? (para bloquear o desbloquear desde la lista). */
export async function lineDmVisible(viewer: GroupsViewer, numberId: string, chatId: string): Promise<boolean> {
  const access = chatAccessSql(viewer);
  const row = await getDb()
    .prepare(`SELECT 1 AS x FROM groups_chats c WHERE c.id = ? AND c.user_id = ? AND c.number_id = ? AND c.kind = 'dm'${access ? ` AND ${access.sql}` : ''}`)
    .get(chatId, viewer.ws, numberId, ...(access?.args ?? []));
  return Boolean(row);
}
