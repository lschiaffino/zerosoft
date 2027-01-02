import type { Migration } from '../migrations';

/**
 * Estados de WhatsApp (historias de 24 h) de Lines y de Inbox (lib/wa-statuses.ts).
 * - `app` 'lines' | 'inbox'; `account_id` la línea (groups_numbers.id) o la cuenta (inbox_accounts.id); `scope_id` el
 *   workspace de la línea o la persona dueña de la cuenta.
 * - `author`: teléfono (dígitos) o "<dígitos>@lid" de quien lo publicó; '' si es propio (`from_me` 1).
 * - `kind` text | image | video; `bg` el fondo de un estado de texto; `media_ref` la referencia para bajar el archivo
 *   del servidor de WhatsApp (como inbox_messages.media_ref).
 * - `expires_at`: 24 h después de publicado; `viewed_at`: cuándo se vio desde zerosoft.
 */
export default {
  id: '20270102_0910_wa_statuses',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS wa_statuses (
      id TEXT PRIMARY KEY,
      app TEXT NOT NULL,
      account_id TEXT NOT NULL,
      scope_id TEXT NOT NULL,
      provider_message_id TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '',
      author_name TEXT NOT NULL DEFAULT '',
      from_me INTEGER NOT NULL DEFAULT 0,
      kind TEXT NOT NULL DEFAULT 'text',
      body TEXT NOT NULL DEFAULT '',
      bg TEXT NOT NULL DEFAULT '',
      media_type TEXT NOT NULL DEFAULT '',
      media_ref TEXT NOT NULL DEFAULT '',
      posted_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      viewed_at TEXT,
      created_at TEXT NOT NULL
    )`);
    await c.execute('CREATE UNIQUE INDEX IF NOT EXISTS wa_statuses_msg ON wa_statuses (app, account_id, provider_message_id)');
    await c.execute('CREATE INDEX IF NOT EXISTS wa_statuses_scope ON wa_statuses (app, scope_id, expires_at)');
    await c.execute('CREATE INDEX IF NOT EXISTS wa_statuses_expiry ON wa_statuses (expires_at)');
  },
} satisfies Migration;
