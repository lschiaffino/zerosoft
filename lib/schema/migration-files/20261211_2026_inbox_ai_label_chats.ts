import type { Migration } from '../migrations';

/**
 * Inbox: etiquetas por IA también en los chats de WhatsApp (lib/inbox/ai-labels.ts).
 *
 * inbox_ai_label_chats guarda cuándo la IA miró por última vez un chat de
 * WhatsApp. Un chat recibe muchos mensajes: se vuelve a preguntar a la IA
 * recién después de AI_LABEL_LIMITS.chatEveryMs; entre medio, lo que llega
 * solo repite lo que piden las carpetas en las que ya está (saltear la
 * bandeja, marcar leído), sin llamar a la IA.
 *
 * Idempotente y tolera correr en paralelo: IF NOT EXISTS.
 */
export default {
  id: '20261211_2026_inbox_ai_label_chats',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS inbox_ai_label_chats (
        thread_id TEXT PRIMARY KEY REFERENCES inbox_threads(id) ON DELETE CASCADE,
        classified_at TEXT NOT NULL
      )
    `);
  },
} satisfies Migration;
