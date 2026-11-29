import type { Migration } from '../migrations';

/**
 * Resumen de updates de Track por email (lib/track-updates-email.ts, como el
 * resumen diario de Pulse en Linear): cada cuánto lo quiere cada persona
 * (apagado, diario o semanal, el lunes), su zona horaria, el último día local
 * en que se reclamó (para mandarlo una sola vez) y cuándo salió el último
 * (los updates nuevos desde ahí).
 */
export default {
  id: '20261129_0025_track_updates_email',
  async up(client) {
    await client.execute(
      "CREATE TABLE IF NOT EXISTS track_updates_email_prefs (user_id TEXT PRIMARY KEY, frequency TEXT NOT NULL DEFAULT 'off', time_zone TEXT NOT NULL DEFAULT '', sent_day TEXT, last_sent_at TEXT, updated_at TEXT NOT NULL)",
    );
  },
} satisfies Migration;
