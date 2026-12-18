import type { Migration } from '../migrations';

/**
 * CRM: lista "Nunca registrar" personal (lib/crm-email-never-log.ts), como la
 * de las preferencias de email de cada usuario en HubSpot. Una fila por
 * persona y workspace; entries es JSON con direcciones y dominios ('[]' es la
 * lista vacía). Se suma a la lista del workspace para los emails de esa
 * persona. Idempotente (IF NOT EXISTS).
 */
export default {
  id: '20261218_1828_crm_never_log_personal',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_never_log_personal (
      workspace_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      entries TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (workspace_id, person_id)
    )`);
  },
} satisfies Migration;
