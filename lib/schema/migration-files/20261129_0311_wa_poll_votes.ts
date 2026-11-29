import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

/**
 * Lines e Inbox: votar en las encuestas de WhatsApp desde la app, con los
 * votos en vivo (lib/wa-poll-votes.ts).
 *
 * - `groups_poll_votes.pending`: 1 = el voto de la línea se mandó desde la
 *   app y el eco del webhook todavía no lo confirmó.
 * - `inbox_poll_votes`: lo mismo para Inbox (un voto por persona y por
 *   encuesta; el de la cuenta misma va como 'me'). Antes Inbox no guardaba
 *   los votos que llegaban.
 * - Triggers del aviso en vivo (wa_live_events, kind 'msg': el chat abierto
 *   se relee): un voto nuevo, cambiado o borrado en Inbox, y la confirmación
 *   y el borrado de un voto en Lines (Lines ya avisaba un voto nuevo o
 *   cambiado, lib/schema/wa-live-triggers.ts).
 * - Los votos de la línea guardados con su teléfono pasan a 'me'.
 * - `voted_by` en las dos tablas: quién mandó el voto propio desde la app.
 *
 * Idempotente y tolera correr en paralelo: addColumn, IF NOT EXISTS y cada
 * trigger se recrea igual (DROP IF EXISTS + CREATE IF NOT EXISTS).
 */
const inboxVoteNote = (row: 'NEW' | 'OLD') =>
  `INSERT INTO wa_live_events (app, scope_id, chat_id, kind) SELECT 'inbox', m.owner_id, m.thread_id, 'msg' FROM inbox_messages m WHERE m.id = ${row}.message_id;`;
const linesVoteNote = (row: 'NEW' | 'OLD') =>
  `INSERT INTO wa_live_events (app, scope_id, chat_id, number_id, kind) SELECT 'lines', m.user_id, m.chat_id, m.number_id, 'msg' FROM groups_messages m WHERE m.id = ${row}.message_id;`;

/**
 * Los triggers de esta migración (tests/unit/wa-archive-sync.test.ts los cuenta con los de wa-live-triggers).
 * Borrar un voto también avisa (un voto propio que no salió vuelve atrás; la fila de un lid que era la misma persona
 * se va): solo si el mensaje sigue, así borrar un chat entero no anota nada por cada voto.
 */
export const WA_LIVE_VOTE_TRIGGERS: Array<[string, string]> = [
  ['wa_live_inbox_vote_ins', `AFTER INSERT ON inbox_poll_votes BEGIN ${inboxVoteNote('NEW')} END`],
  ['wa_live_inbox_vote_upd', `AFTER UPDATE ON inbox_poll_votes WHEN OLD.options IS NOT NEW.options OR OLD.pending IS NOT NEW.pending BEGIN ${inboxVoteNote('NEW')} END`],
  ['wa_live_inbox_vote_del', `AFTER DELETE ON inbox_poll_votes BEGIN ${inboxVoteNote('OLD')} END`],
  ['wa_live_lines_vote_ok', `AFTER UPDATE ON groups_poll_votes WHEN OLD.options IS NEW.options AND OLD.pending IS NOT NEW.pending BEGIN ${linesVoteNote('NEW')} END`],
  ['wa_live_lines_vote_del', `AFTER DELETE ON groups_poll_votes BEGIN ${linesVoteNote('OLD')} END`],
];

/** El teléfono de la línea de la encuesta de un voto (para pasar a 'me' los votos propios guardados por teléfono). */
const OWN_PHONE = `(SELECT n.phone FROM groups_messages m JOIN groups_numbers n ON n.id = m.number_id WHERE m.id = groups_poll_votes.message_id AND n.phone <> '')`;

export default {
  id: '20261129_0311_wa_poll_votes',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE groups_poll_votes ADD COLUMN pending INTEGER NOT NULL DEFAULT 0');
    // Un voto de la línea guardado antes con su propio teléfono (el agregado de Evolution) pasa a ser el voto propio:
    // si no, con el voto propio nuevo ('me') contaría dos veces. Si ya hay uno propio, el viejo se va.
    await c.execute(`UPDATE OR IGNORE groups_poll_votes SET voter = 'me' WHERE voter <> 'me' AND voter = ${OWN_PHONE}`);
    await c.execute(`DELETE FROM groups_poll_votes WHERE voter <> 'me' AND voter = ${OWN_PHONE}`);
    await c.execute(`
      CREATE TABLE IF NOT EXISTS inbox_poll_votes (
        message_id TEXT NOT NULL REFERENCES inbox_messages(id) ON DELETE CASCADE,
        voter TEXT NOT NULL,
        voter_name TEXT NOT NULL DEFAULT '',
        options TEXT NOT NULL DEFAULT '[]',
        pending INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (message_id, voter)
      )`);
    // Quién mandó el voto propio desde la app (la persona del equipo en Lines, la dueña en Inbox); NULL si no salió de acá.
    await addColumn(c, 'ALTER TABLE groups_poll_votes ADD COLUMN voted_by TEXT');
    await addColumn(c, 'ALTER TABLE inbox_poll_votes ADD COLUMN voted_by TEXT');
    for (const [name, body] of WA_LIVE_VOTE_TRIGGERS) {
      await c.execute(`DROP TRIGGER IF EXISTS ${name}`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS ${name} ${body}`);
    }
  },
} satisfies Migration;
