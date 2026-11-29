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
 *   se relee): un voto nuevo o cambiado en Inbox, y la confirmación del voto
 *   propio en las dos apps (Lines ya avisaba un voto nuevo o cambiado,
 *   lib/schema/wa-live-triggers.ts).
 *
 * Idempotente y tolera correr en paralelo: addColumn, IF NOT EXISTS y cada
 * trigger se recrea igual (DROP IF EXISTS + CREATE IF NOT EXISTS).
 */
const inboxVoteNote = `INSERT INTO wa_live_events (app, scope_id, chat_id, kind) SELECT 'inbox', m.owner_id, m.thread_id, 'msg' FROM inbox_messages m WHERE m.id = NEW.message_id;`;
const linesVoteNote = `INSERT INTO wa_live_events (app, scope_id, chat_id, number_id, kind) SELECT 'lines', m.user_id, m.chat_id, m.number_id, 'msg' FROM groups_messages m WHERE m.id = NEW.message_id;`;

/** Los triggers de esta migración (tests/unit/wa-archive-sync.test.ts los cuenta con los de wa-live-triggers). */
export const WA_LIVE_VOTE_TRIGGERS: Array<[string, string]> = [
  ['wa_live_inbox_vote_ins', `AFTER INSERT ON inbox_poll_votes BEGIN ${inboxVoteNote} END`],
  ['wa_live_inbox_vote_upd', `AFTER UPDATE ON inbox_poll_votes WHEN OLD.options IS NOT NEW.options OR OLD.pending IS NOT NEW.pending BEGIN ${inboxVoteNote} END`],
  ['wa_live_lines_vote_ok', `AFTER UPDATE ON groups_poll_votes WHEN OLD.options IS NEW.options AND OLD.pending IS NOT NEW.pending BEGIN ${linesVoteNote} END`],
];

export default {
  id: '20261129_0311_wa_poll_votes',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE groups_poll_votes ADD COLUMN pending INTEGER NOT NULL DEFAULT 0');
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
    for (const [name, body] of WA_LIVE_VOTE_TRIGGERS) {
      await c.execute(`DROP TRIGGER IF EXISTS ${name}`);
      await c.execute(`CREATE TRIGGER IF NOT EXISTS ${name} ${body}`);
    }
  },
} satisfies Migration;
