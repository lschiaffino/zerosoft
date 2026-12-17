import type { Migration } from '../migrations';

/**
 * Lines: mensajes automáticos por línea, como los de WhatsApp Business (bienvenida y ausencia; lib/groups-auto-replies.ts).
 *
 * - `groups_auto_replies`: los ajustes de cada línea (JSON en `data`, lib/wa-auto-reply-rules.ts). `active` = hay algo
 *   prendido; `since` = desde cuándo contesta (guardar vuelve a contar desde ahí). El cron de cada minuto parte de
 *   `idx_groups_auto_replies_active`, así sin nada prendido no lee nada más (tests/unit/fewer-reads.test.ts).
 * - `groups_auto_reply_seen`: el último mensaje que llegó a cada chat y ya se miró (claim: compare-and-set por la hora).
 * - `groups_auto_reply_sent`: cuándo se mandó por última vez cada mensaje a cada chat (claim antes de mandar).
 *
 * Idempotente y tolera correr en paralelo.
 */
export default {
  id: '20261217_1910_lines_auto_replies',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS groups_auto_replies (
      number_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      data TEXT NOT NULL DEFAULT '{}',
      active INTEGER NOT NULL DEFAULT 0,
      since TEXT,
      updated_by TEXT,
      updated_at TEXT NOT NULL
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_groups_auto_replies_active ON groups_auto_replies(user_id) WHERE active = 1');
    await c.execute(`CREATE TABLE IF NOT EXISTS groups_auto_reply_seen (
      chat_id TEXT PRIMARY KEY,
      msg_id TEXT NOT NULL,
      at TEXT NOT NULL
    )`);
    await c.execute(`CREATE TABLE IF NOT EXISTS groups_auto_reply_sent (
      chat_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      sent_at TEXT NOT NULL,
      PRIMARY KEY (chat_id, kind)
    )`);
  },
} satisfies Migration;
