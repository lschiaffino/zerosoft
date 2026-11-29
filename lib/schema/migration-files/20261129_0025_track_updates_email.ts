import type { Migration } from '../migrations';

/**
 * Resumen de updates de Track por email (lib/track-updates-email.ts, como el
 * resumen diario de Pulse en Linear): cada cuánto lo quiere cada persona
 * (apagado, diario o semanal, el lunes), su zona horaria y el último día local
 * en que se reclamó (para mandarlo una sola vez). Aparte, hasta dónde llegó lo
 * mandado en cada workspace (track_updates_email_windows): el email es del
 * workspace activo, y lo de otro workspace espera a que vuelva a ese. La
 * ventana avanza recién cuando el email salió: mientras tanto queda pendiente
 * (pending_until, desde pending_at) y un reintento manda esa misma ventana con
 * la misma clave; sending_at marca que un tick la está mandando ahora.
 */
export default {
  id: '20261129_0025_track_updates_email',
  async up(client) {
    await client.execute(
      "CREATE TABLE IF NOT EXISTS track_updates_email_prefs (user_id TEXT PRIMARY KEY, frequency TEXT NOT NULL DEFAULT 'off', time_zone TEXT NOT NULL DEFAULT '', sent_day TEXT, updated_at TEXT NOT NULL)",
    );
    await client.execute(
      'CREATE TABLE IF NOT EXISTS track_updates_email_windows (user_id TEXT NOT NULL, workspace_key TEXT NOT NULL, last_sent_at TEXT NOT NULL, pending_until TEXT, pending_at TEXT, sending_at TEXT, PRIMARY KEY (user_id, workspace_key))',
    );
  },
} satisfies Migration;
