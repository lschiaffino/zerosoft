/**
 * Inbox: los contactos bloqueados de uno de tus números de WhatsApp, como Ajustes › Privacidad › Contactos bloqueados.
 * La lista sale de los chats 1:1 marcados (`info.blocked`, setBlocked en lib/inbox/wa-meta.ts): WhatsApp no le pasa
 * su lista a los dispositivos vinculados, así que lo que se ve es lo bloqueado desde zerosoft. "Agregar" busca entre
 * los chats 1:1 del número que todavía no están bloqueados. Mismo formato que Lines (lib/groups-blocked.ts), para el
 * mismo diálogo. Server-only.
 */
import { getDb } from '../db';
import type { ThreadRow } from './core';

export interface InboxBlockedDto {
  /** El chat 1:1 (para desbloquear o abrirlo). */
  id: string;
  /** Vacío si no se sabe (un chat por lid sin nombre): la pantalla dice "Contacto de WhatsApp". */
  name: string;
  /** Sin "+"; vacío si no se sabe. */
  phone: string;
  blockedAt: string | null;
}

export const BLOCKED_MAX = 500;
export const CANDIDATES_MAX = 30;

type Row = Pick<ThreadRow, 'id' | 'title' | 'handle' | 'external_id'>;

/** Sin info (o sin JSON válido) cuenta como no bloqueado: COALESCE, así el NOT de los candidatos no da NULL. */
const BLOCKED_SQL = `(COALESCE(CASE WHEN json_valid(t.info) THEN json_extract(t.info, '$.blocked') END, 0) = 1)`;

function dto(r: Row): InboxBlockedDto {
  const lid = /@lid$/i.test(r.external_id);
  const digits = (s: string) => s.replace(/\D/g, '');
  const phone = lid ? '' : digits(r.handle || '') || digits(r.external_id.replace(/@.*/, ''));
  const title = lid && /^\+?\d+$/.test(r.title) ? '' : r.title;
  return { id: r.id, name: title || (phone ? `+${phone}` : ''), phone, blockedAt: null };
}

/** Los chats 1:1 bloqueados del número, por nombre. */
export async function listInboxBlocked(owner: string, accountId: string): Promise<InboxBlockedDto[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT t.id, t.title, t.handle, t.external_id FROM inbox_threads t
        WHERE t.owner_id = ? AND t.account_id = ? AND t.channel = 'whatsapp' AND t.kind = 'dm' AND t.removed_at IS NULL AND ${BLOCKED_SQL}
        ORDER BY (t.title = ''), lower(t.title), t.handle, t.id LIMIT ${BLOCKED_MAX}`,
    )
    .all(owner, accountId)) as Row[];
  return rows.map(dto);
}

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** "Agregar contacto bloqueado": chats 1:1 del número sin bloquear que coinciden con `q` (nombre o número). */
export async function inboxBlockCandidates(owner: string, accountId: string, q: string): Promise<InboxBlockedDto[]> {
  const term = q.trim().slice(0, 100);
  const digits = term.replace(/\D/g, '');
  const args: string[] = [owner, accountId];
  let match = '';
  if (term) {
    const or = [`t.title LIKE ? ESCAPE '\\'`];
    args.push(`%${likeEscape(term)}%`);
    if (digits.length >= 3) {
      or.push(`t.handle LIKE ? ESCAPE '\\'`);
      args.push(`%${likeEscape(digits)}%`);
    }
    match = ` AND (${or.join(' OR ')})`;
  }
  const rows = (await getDb()
    .prepare(
      `SELECT t.id, t.title, t.handle, t.external_id FROM inbox_threads t
        WHERE t.owner_id = ? AND t.account_id = ? AND t.channel = 'whatsapp' AND t.kind = 'dm' AND t.removed_at IS NULL AND NOT ${BLOCKED_SQL}${match}
        ORDER BY (t.last_message_at IS NULL), t.last_message_at DESC, t.id LIMIT ${CANDIDATES_MAX}`,
    )
    .all(...args)) as Row[];
  return rows.map(dto);
}

/** ¿El chat es un 1:1 de ese número de la persona? (para bloquear o desbloquear desde la lista). */
export async function inboxDmOf(owner: string, accountId: string, threadId: string): Promise<boolean> {
  const row = await getDb()
    .prepare(`SELECT 1 AS x FROM inbox_threads WHERE id = ? AND owner_id = ? AND account_id = ? AND channel = 'whatsapp' AND kind = 'dm' AND removed_at IS NULL`)
    .get(threadId, owner, accountId);
  return Boolean(row);
}
