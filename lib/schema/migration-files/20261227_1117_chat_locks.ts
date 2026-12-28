import type { Migration } from '../migrations';

/**
 * Lines e Inbox: chats bloqueados, como "Bloquear chat" de WhatsApp (lib/chat-lock.ts).
 *
 * - chat_locks: los chats que cada persona bloqueó, por app ('lines' o 'inbox'). Es de la persona, no del chat:
 *   en Lines el resto del equipo sigue viendo el chat como siempre. `ws` es el workspace del chat (Lines) o la
 *   dueña del buzón (Inbox).
 * - chat_lock_pins: el PIN de cada persona, con hash scrypt (nunca el PIN). Vale para las dos apps.
 * - chat_lock_unlocks: las aperturas con el PIN, una por navegador (hash del token de su cookie), con vencimiento.
 *
 * Idempotente: todo con IF NOT EXISTS. No toca filas existentes.
 */
export default {
  id: '20261227_1117_chat_locks',
  up: async (c) => {
    await c.execute(
      `CREATE TABLE IF NOT EXISTS chat_locks (
        person_id TEXT NOT NULL,
        app TEXT NOT NULL,
        chat_id TEXT NOT NULL,
        ws TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (person_id, app, chat_id)
      )`,
    );
    await c.execute(
      `CREATE TABLE IF NOT EXISTS chat_lock_pins (
        user_id TEXT PRIMARY KEY,
        pin_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    );
    await c.execute(
      `CREATE TABLE IF NOT EXISTS chat_lock_unlocks (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        until TEXT NOT NULL
      )`,
    );
    await c.execute('CREATE INDEX IF NOT EXISTS idx_chat_lock_unlocks_user ON chat_lock_unlocks(user_id)');
  },
} satisfies Migration;
