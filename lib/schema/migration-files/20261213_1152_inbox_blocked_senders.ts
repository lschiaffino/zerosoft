import type { Migration } from '../migrations';

/**
 * Inbox, bloquear a un remitente de correo (lib/inbox/subscriptions.ts): sobre todo un boletín que sigue escribiendo
 * después de la baja. Por dueña y dirección en minúsculas; sus correos nuevos van directo a Hecho. Idempotente.
 */
export default {
  id: '20261213_1152_inbox_blocked_senders',
  up: async (c) => {
    await c.execute(
      'CREATE TABLE IF NOT EXISTS inbox_blocked_senders (owner_id TEXT NOT NULL, handle TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (owner_id, handle))',
    );
  },
} satisfies Migration;
