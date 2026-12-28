import type { Migration } from '../migrations';

/**
 * Límites de email a personas de afuera de un workspace (lib/outbound-guard.ts).
 *
 * - `outbound_mail_log`: una fila por email que salió a nombre de un workspace hacia alguien de afuera (invitaciones
 *   y recordatorios de Sign, etc.). Solo el dominio del destinatario, nunca la dirección. Sirve para el tope del día
 *   y para notar volumen raro (muchos dominios distintos en poco tiempo, el mismo documento a muchas empresas). El
 *   cron horario borra las de más de 30 días.
 * - `outbound_mail_state`: por workspace (owner), si su correo de salida está en pausa y por qué, cuándo se avisó al
 *   staff, cuándo el staff lo reanudó (lo de antes no vuelve a contar) y si el staff lo marcó de confianza (sin el
 *   tope de los workspaces nuevos).
 *
 * Idempotente y tolera correr en paralelo (IF NOT EXISTS).
 */
export default {
  id: '20261217_0416_outbound_mail_guard',
  up: async (c) => {
    await c.execute(
      'CREATE TABLE IF NOT EXISTS outbound_mail_log (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, source TEXT NOT NULL, domain TEXT NOT NULL, doc_key TEXT, sent_at TEXT NOT NULL)',
    );
    await c.execute('CREATE INDEX IF NOT EXISTS idx_outbound_mail_log_owner ON outbound_mail_log (owner_id, sent_at)');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_outbound_mail_log_sent ON outbound_mail_log (sent_at)');
    await c.execute(
      'CREATE TABLE IF NOT EXISTS outbound_mail_state (owner_id TEXT PRIMARY KEY, paused_at TEXT, paused_reason TEXT, resumed_at TEXT, trusted_at TEXT, updated_at TEXT NOT NULL)',
    );
  },
} satisfies Migration;
