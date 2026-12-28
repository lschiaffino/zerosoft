import type { Migration } from '../migrations';

/**
 * Track › Updates: la frecuencia por defecto del resumen de updates (Pulse) de cada workspace
 * (lib/track-updates-email.ts). La elige un admin (apagado, diario o semanal) y vale para quien no eligió la suya
 * (sin fila en track_updates_email_prefs, o con frequency 'default'). `workspace_key` es la clave del workspace de
 * las ventanas del resumen (`<team>:<dueño>`); `owner_id` sirve para encontrar a sus miembros desde el tick.
 *
 * Idempotente y tolera correr en paralelo: tabla e índice IF NOT EXISTS.
 */
export default {
  id: '20261205_1317_track_pulse_defaults',
  up: async (c) => {
    await c.execute(
      "CREATE TABLE IF NOT EXISTS track_pulse_defaults (workspace_key TEXT PRIMARY KEY, owner_id TEXT NOT NULL, team_id TEXT, frequency TEXT NOT NULL DEFAULT 'off', updated_by TEXT, updated_at TEXT NOT NULL)",
    );
    await c.execute('CREATE INDEX IF NOT EXISTS track_pulse_defaults_owner ON track_pulse_defaults (owner_id, frequency)');
  },
} satisfies Migration;
