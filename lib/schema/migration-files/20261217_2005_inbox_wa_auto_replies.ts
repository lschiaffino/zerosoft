import type { Migration } from '../migrations';

/**
 * Inbox: mensajes automáticos de bienvenida y ausencia por número de WhatsApp, como en Lines por línea
 * (lib/inbox/wa-auto-replies.ts; las reglas, lib/wa-auto-reply-rules.ts).
 *
 * - `inbox_wa_auto_replies`: los ajustes de cada número (JSON en `data`). `workspace_id`: desde dónde se guardó (quién
 *   es interno). `active` = hay algo prendido; `since` = desde cuándo contesta. El cron parte de
 *   `idx_inbox_wa_auto_replies_active`: sin nada prendido no lee nada más (tests/unit/fewer-reads.test.ts).
 * - `inbox_wa_auto_seen`: el último mensaje que llegó a cada chat y ya se miró (claim por la hora).
 * - `inbox_wa_auto_sent`: cuándo se mandó por última vez cada mensaje a cada chat (claim antes de mandar).
 *
 * Idempotente y tolera correr en paralelo.
 */
export default {
  id: '20261217_2005_inbox_wa_auto_replies',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS inbox_wa_auto_replies (
      account_id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      data TEXT NOT NULL DEFAULT '{}',
      active INTEGER NOT NULL DEFAULT 0,
      since TEXT,
      updated_at TEXT NOT NULL
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_inbox_wa_auto_replies_active ON inbox_wa_auto_replies(owner_id) WHERE active = 1');
    await c.execute(`CREATE TABLE IF NOT EXISTS inbox_wa_auto_seen (
      thread_id TEXT PRIMARY KEY,
      msg_id TEXT NOT NULL,
      at TEXT NOT NULL
    )`);
    await c.execute(`CREATE TABLE IF NOT EXISTS inbox_wa_auto_sent (
      thread_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      sent_at TEXT NOT NULL,
      PRIMARY KEY (thread_id, kind)
    )`);
  },
} satisfies Migration;
