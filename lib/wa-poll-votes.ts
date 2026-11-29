/**
 * Lines e Inbox: los votos de las encuestas de WhatsApp, uno por persona y
 * por encuesta (groups_poll_votes para Lines, inbox_poll_votes para Inbox;
 * migración 20261129_0130_wa_poll_votes). El último voto reemplaza al
 * anterior; vacío = la persona sacó su voto.
 *
 * El voto de la cuenta misma va bajo POLL_ME (lib/groups-polls.ts):
 *
 * - votado desde la app: se guarda antes de mandarlo, con `pending = 1`
 *   (la pantalla lo muestra enseguida); si el proveedor falla, vuelve a lo
 *   que había;
 * - el eco del webhook (fromMe) cae en la misma fila: confirma (`pending = 0`)
 *   sin contar dos veces, o la cambia si en el teléfono se votó otra cosa.
 *
 * Server-only.
 */
import { getDb } from './db';
import { POLL_ME, type PollVoteRow } from './groups-polls';
import { phoneForLid, type WaApp } from './wa-contacts';

export type VoteTable = 'groups_poll_votes' | 'inbox_poll_votes';

/** Qué hizo un voto que llegó: nuevo, cambió, confirmó el propio (mismo voto, ya no pendiente) o nada. */
export type VoteChange = 'new' | 'changed' | 'confirmed' | 'same';

interface Stored {
  options: string;
  pending: number | null;
  voter_name: string;
  updated_at: string;
}

const MAX_NAME = 120;

function sameOptions(a: string, b: string[]): boolean {
  try {
    const prev = JSON.parse(a) as unknown;
    return Array.isArray(prev) && prev.length === b.length && prev.every((x, i) => x === b[i]);
  } catch {
    return false;
  }
}

async function stored(table: VoteTable, messageId: string, voter: string): Promise<Stored | null> {
  return ((await getDb().prepare(`SELECT options, pending, voter_name, updated_at FROM ${table} WHERE message_id = ? AND voter = ?`).get(messageId, voter)) as Stored | undefined) ?? null;
}

/**
 * Guarda un voto que llegó por el webhook (o por el historial). `options`: ya validadas contra la encuesta.
 * El mismo voto otra vez (un reintento del proveedor) no escribe nada.
 */
export async function storeIncomingVote(table: VoteTable, messageId: string, voter: string, name: string, options: string[], at = new Date().toISOString()): Promise<VoteChange> {
  const prev = await stored(table, messageId, voter);
  const json = JSON.stringify(options);
  const cleanName = (voter === POLL_ME ? '' : name).slice(0, MAX_NAME);
  if (!prev && !options.length) return 'same';
  if (prev && sameOptions(prev.options, options)) {
    if (!prev.pending) return 'same';
    await getDb().prepare(`UPDATE ${table} SET pending = 0 WHERE message_id = ? AND voter = ? AND pending = 1`).run(messageId, voter);
    return 'confirmed';
  }
  await getDb()
    .prepare(
      `INSERT INTO ${table} (message_id, voter, voter_name, options, pending, updated_at) VALUES (?, ?, ?, ?, 0, ?)
       ON CONFLICT(message_id, voter) DO UPDATE SET options = excluded.options, pending = 0, updated_at = excluded.updated_at,
         voter_name = CASE WHEN excluded.voter_name != '' THEN excluded.voter_name ELSE ${table}.voter_name END`,
    )
    .run(messageId, voter, cleanName, json, at);
  return prev ? 'changed' : 'new';
}

/** El voto propio antes de mandarlo (lo que había, para volver si el proveedor falla). */
export interface OwnVoteUndo {
  prev: Stored | null;
}

/** Guarda el voto propio que se va a mandar, como pendiente hasta el eco. Devuelve con qué deshacerlo. */
export async function castOwnVote(table: VoteTable, messageId: string, options: string[], at = new Date().toISOString()): Promise<OwnVoteUndo> {
  const prev = await stored(table, messageId, POLL_ME);
  await getDb()
    .prepare(
      `INSERT INTO ${table} (message_id, voter, voter_name, options, pending, updated_at) VALUES (?, ?, '', ?, 1, ?)
       ON CONFLICT(message_id, voter) DO UPDATE SET options = excluded.options, pending = 1, updated_at = excluded.updated_at`,
    )
    .run(messageId, POLL_ME, JSON.stringify(options), at);
  return { prev };
}

/** El proveedor no lo mandó: el voto propio vuelve a lo que era (si nadie lo cambió mientras tanto). */
export async function undoOwnVote(table: VoteTable, messageId: string, undo: OwnVoteUndo): Promise<void> {
  if (!undo.prev) {
    await getDb().prepare(`DELETE FROM ${table} WHERE message_id = ? AND voter = ? AND pending = 1`).run(messageId, POLL_ME);
    return;
  }
  await getDb()
    .prepare(`UPDATE ${table} SET options = ?, pending = ?, updated_at = ? WHERE message_id = ? AND voter = ? AND pending = 1`)
    .run(undo.prev.options, undo.prev.pending ?? 0, undo.prev.updated_at, messageId, POLL_ME);
}

/** Los votos de esas encuestas, por mensaje. */
export async function readVotes(table: VoteTable, messageIds: string[]): Promise<Map<string, PollVoteRow[]>> {
  const out = new Map<string, PollVoteRow[]>();
  const ids = [...new Set(messageIds.filter(Boolean))].slice(0, 500);
  if (!ids.length) return out;
  const rows = (await getDb()
    .prepare(`SELECT message_id, voter, voter_name, options, pending, updated_at FROM ${table} WHERE message_id IN (${ids.map(() => '?').join(',')})`)
    .all(...ids)) as Array<PollVoteRow & { message_id: string }>;
  for (const r of rows) out.set(r.message_id, [...(out.get(r.message_id) ?? []), r]);
  return out;
}

/**
 * El teléfono de quien votó solo con su lid, si la libreta de la línea o de la cuenta lo conoce ('' si no). Con el
 * teléfono, el mismo voto que llega una vez por lid y otra por teléfono cae en la misma fila.
 */
export async function lidVoterPhone(app: WaApp, accountId: string, ev: { voterPhone?: string; voterLid?: string; fromMe?: boolean }): Promise<string> {
  if (ev.fromMe || ev.voterPhone || !ev.voterLid) return '';
  return phoneForLid({ app, accountId }, ev.voterLid).catch(() => '');
}

/** Un voto que llegó con teléfono y lid: si antes quedó guardado por el lid, esa fila se va (es la misma persona). */
export async function dropLidTwin(table: VoteTable, messageId: string, voter: string, lid: string | undefined): Promise<void> {
  if (!lid || voter === POLL_ME || voter.endsWith('@lid')) return;
  await getDb().prepare(`DELETE FROM ${table} WHERE message_id = ? AND voter = ?`).run(messageId, `${lid.replace(/\D/g, '')}@lid`);
}
