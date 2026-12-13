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
import { POLL_ME, POLL_PENDING_MS, type PollVoteRow } from './groups-polls';
import { phoneForLid, rememberContacts, type ContactScope, type WaApp } from './wa-contacts';

export type VoteTable = 'groups_poll_votes' | 'inbox_poll_votes';

/** Qué hizo un voto que llegó: nuevo, cambió, confirmó el propio (mismo voto, ya no pendiente) o nada. */
export type VoteChange = 'new' | 'changed' | 'confirmed' | 'same';

interface Stored {
  options: string;
  pending: number | null;
  voter_name: string;
  updated_at: string;
  voted_by?: string | null;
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
  return ((await getDb().prepare(`SELECT options, pending, voter_name, updated_at, voted_by FROM ${table} WHERE message_id = ? AND voter = ?`).get(messageId, voter)) as Stored | undefined) ?? null;
}

/**
 * Guarda un voto que llegó por el webhook (o por el historial). `options`: ya validadas contra la encuesta.
 * El mismo voto otra vez (un reintento del proveedor, también dos entregas a la vez) no escribe nada: la escritura
 * es condicional y lo que dice es lo que cambió de verdad.
 *
 * El eco del voto propio mientras hay uno pendiente con otras opciones es el de un voto anterior (tocar dos
 * opciones seguidas manda dos votos, y sus ecos pueden llegar tarde o al revés): no pisa al pendiente. Pasado
 * POLL_PENDING_MS sin eco, lo que llega del teléfono vuelve a mandar.
 *
 * `at`: cuándo votó. Con `olderLoses` (las respuestas a eventos, que traen la hora de WhatsApp), lo más viejo que lo
 * guardado no lo pisa: el historial que vuelve a llegar al re-vincular no deshace una respuesta más nueva.
 */
export async function storeIncomingVote(
  table: VoteTable,
  messageId: string,
  voter: string,
  name: string,
  options: string[],
  at = new Date().toISOString(),
  opts: { olderLoses?: boolean } = {},
): Promise<VoteChange> {
  const prev = await stored(table, messageId, voter);
  // Con la hora de WhatsApp (`olderLoses`): lo que llega del historial o tarde, más viejo que lo guardado, no lo pisa.
  if (opts.olderLoses && prev && !prev.pending && Date.parse(at) < Date.parse(prev.updated_at)) return 'same';
  const json = JSON.stringify(options);
  const cleanName = (voter === POLL_ME ? '' : name).slice(0, MAX_NAME);
  if (!prev && !options.length) return 'same';
  if (prev && sameOptions(prev.options, options)) {
    if (!prev.pending) return 'same';
    const r = await getDb().prepare(`UPDATE ${table} SET pending = 0 WHERE message_id = ? AND voter = ? AND pending = 1 AND options = ?`).run(messageId, voter, prev.options);
    return r.changes ? 'confirmed' : 'same';
  }
  if (prev && voter === POLL_ME && prev.pending && Date.parse(at) - Date.parse(prev.updated_at) < POLL_PENDING_MS) return 'same';
  const r = await getDb()
    .prepare(
      `INSERT INTO ${table} (message_id, voter, voter_name, options, pending, updated_at) VALUES (?, ?, ?, ?, 0, ?)
       ON CONFLICT(message_id, voter) DO UPDATE SET options = excluded.options, pending = 0, updated_at = excluded.updated_at, voted_by = NULL,
         voter_name = CASE WHEN excluded.voter_name != '' THEN excluded.voter_name ELSE ${table}.voter_name END
       WHERE ${table}.options IS NOT excluded.options OR ${table}.pending = 1`,
    )
    .run(messageId, voter, cleanName, json, at);
  if (!r.changes) return 'same';
  return prev ? 'changed' : 'new';
}

/** El voto propio que está guardado ([] si no hay), para no mandar otra vez el mismo. */
export async function ownVote(table: VoteTable, messageId: string): Promise<string[]> {
  const prev = await stored(table, messageId, POLL_ME);
  try {
    const v = prev ? (JSON.parse(prev.options) as unknown) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** El voto propio antes de mandarlo (lo que había, para volver si el proveedor falla) y lo que se escribió. */
export interface OwnVoteUndo {
  prev: Stored | null;
  options: string;
  at: string;
}

/**
 * Guarda el voto propio que se va a mandar, como pendiente hasta el eco, con quién lo mandó (`actor`: la persona del
 * equipo en Lines, la dueña en Inbox; un voto que después cambia desde el teléfono lo deja en NULL). Devuelve con qué
 * deshacerlo.
 */
export async function castOwnVote(table: VoteTable, messageId: string, options: string[], actor: string | null, at = new Date().toISOString()): Promise<OwnVoteUndo> {
  const prev = await stored(table, messageId, POLL_ME);
  const json = JSON.stringify(options);
  await getDb()
    .prepare(
      `INSERT INTO ${table} (message_id, voter, voter_name, options, pending, updated_at, voted_by) VALUES (?, ?, '', ?, 1, ?, ?)
       ON CONFLICT(message_id, voter) DO UPDATE SET options = excluded.options, pending = 1, updated_at = excluded.updated_at, voted_by = excluded.voted_by`,
    )
    .run(messageId, POLL_ME, json, at, actor);
  return { prev, options: json, at };
}

/**
 * El proveedor lo mandó y no va a llegar un eco (Evolution con el parche 0017): el voto deja de estar pendiente. Solo
 * si la fila sigue siendo la de este voto (otro voto mandado mientras tanto no se toca).
 */
export async function confirmOwnVote(table: VoteTable, messageId: string, undo: OwnVoteUndo): Promise<void> {
  await getDb()
    .prepare(`UPDATE ${table} SET pending = 0 WHERE message_id = ? AND voter = ? AND pending = 1 AND options = ? AND updated_at = ?`)
    .run(messageId, POLL_ME, undo.options, undo.at);
}

/**
 * El proveedor no lo mandó: el voto propio vuelve a lo que era. Solo si la fila sigue siendo la que escribió este
 * voto: en Lines vota cualquiera que vea el chat, y el voto que otra persona mandó mientras tanto no se toca.
 */
export async function undoOwnVote(table: VoteTable, messageId: string, undo: OwnVoteUndo): Promise<void> {
  const mine = 'message_id = ? AND voter = ? AND pending = 1 AND options = ? AND updated_at = ?';
  if (!undo.prev) {
    await getDb().prepare(`DELETE FROM ${table} WHERE ${mine}`).run(messageId, POLL_ME, undo.options, undo.at);
    return;
  }
  await getDb()
    .prepare(`UPDATE ${table} SET options = ?, pending = ?, updated_at = ?, voted_by = ? WHERE ${mine}`)
    .run(undo.prev.options, undo.prev.pending ?? 0, undo.prev.updated_at, undo.prev.voted_by ?? null, messageId, POLL_ME, undo.options, undo.at);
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

/**
 * Un voto que llegó con teléfono y lid (Evolution: el teléfono en participantAlt) es de la misma persona por los
 * dos lados: la libreta aprende el par (un voto que después llega solo por el lid cae en la fila del teléfono) y la
 * fila que haya quedado guardada por el lid se va.
 */
export async function joinLidTwin(table: VoteTable, scope: ContactScope, messageId: string, voter: string, lid: string | undefined): Promise<void> {
  if (!lid || voter === POLL_ME || voter.endsWith('@lid') || !/^\d{5,20}$/.test(voter)) return;
  const digits = lid.replace(/\D/g, '');
  await rememberContacts(scope, [{ phone: voter, lid: digits }]).catch(() => null);
  await getDb().prepare(`DELETE FROM ${table} WHERE message_id = ? AND voter = ?`).run(messageId, `${digits}@lid`);
}
