import type { Migration } from '../migrations';

/**
 * Inbox: la versión del chat abierto (inbox_threads.rev, migración 390_inbox_revisions) sube también con los votos de
 * encuestas y las respuestas a eventos (inbox_poll_votes) y con las aperturas de un correo con confirmación de lectura
 * (inbox_email_opens). El chat abierto los muestra pero viven fuera de inbox_messages: sin esto, el eco de un voto o
 * una apertura no cambiaba la etiqueta, la pantalla recibía 304 y seguía diciendo "Esperando a WhatsApp".
 *
 * Idempotente y tolera correr en paralelo: CREATE TRIGGER IF NOT EXISTS.
 */
const bump = (msg: string) => `UPDATE inbox_threads SET rev = rev + 1 WHERE id = (SELECT thread_id FROM inbox_messages WHERE id = ${msg});`;

export default {
  id: '20261216_0033_inbox_rev_votes_opens',
  up: async (c) => {
    await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_poll_votes_rev_insert AFTER INSERT ON inbox_poll_votes BEGIN ${bump('NEW.message_id')} END`);
    await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_poll_votes_rev_update AFTER UPDATE ON inbox_poll_votes BEGIN ${bump('NEW.message_id')} END`);
    await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_poll_votes_rev_delete AFTER DELETE ON inbox_poll_votes BEGIN ${bump('OLD.message_id')} END`);
    await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_email_opens_rev_insert AFTER INSERT ON inbox_email_opens BEGIN ${bump('NEW.message_id')} END`);
    await c.execute(`CREATE TRIGGER IF NOT EXISTS trg_inbox_email_opens_rev_update AFTER UPDATE ON inbox_email_opens BEGIN ${bump('NEW.message_id')} END`);
  },
} satisfies Migration;
