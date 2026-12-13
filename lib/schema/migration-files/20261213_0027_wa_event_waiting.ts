import type { Migration } from '../migrations';

/**
 * Lines e Inbox: respuestas a eventos de WhatsApp (Voy, Quizás, No voy) que llegaron antes que el evento
 * (lib/wa-event-waiting.ts). El historial de WhatsApp llega en varias tandas y una respuesta puede venir en una tanda
 * anterior a la del evento, o en vivo antes del mensaje del evento: queda acá hasta que el evento se guarda, y
 * entonces pasa a groups_poll_votes / inbox_poll_votes. Una fila por cuenta, evento y persona (la más nueva gana);
 * lo que nunca encuentra su evento se borra a los 30 días.
 *
 * - `app`: 'lines' | 'inbox'; `account_id`: la línea (groups_numbers.id) o la cuenta (inbox_accounts.id).
 * - `event_id`: el id del mensaje del evento en el proveedor.
 * - `voter`: quién respondió ('me', el teléfono o 'lid:<dígitos>').
 * - `ev`: el evento `event_response` entero (JSON), para guardarlo después igual que en vivo.
 * - `at`: cuándo respondió (la hora de WhatsApp, o la de llegada si no la dio).
 */
export default {
  id: '20261213_0027_wa_event_waiting',
  async up(client) {
    await client.execute(
      `CREATE TABLE IF NOT EXISTS wa_event_waiting (
        app TEXT NOT NULL,
        account_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        voter TEXT NOT NULL,
        ev TEXT NOT NULL,
        at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (app, account_id, event_id, voter)
      )`,
    );
    await client.execute('CREATE INDEX IF NOT EXISTS idx_wa_event_waiting_created ON wa_event_waiting(created_at)');
  },
} satisfies Migration;
