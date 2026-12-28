import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * Single logout SAML (ee/saml/logout):
 * - saml_connections.idp_slo_url: la URL de SLO del IdP (de su metadata o a mano).
 * - saml_sp_keys: el par de claves con el que el workspace firma sus LogoutRequest y
 *   LogoutResponse (la privada cifrada con lib/secret-box) y su certificado autofirmado, que va
 *   en la metadata del SP para que el IdP lo verifique.
 * - saml_requests.kind: 'login' (AuthnRequest) o 'logout' (LogoutRequest): un id de un tipo
 *   nunca vale como respuesta del otro.
 * - saml_tickets y user_sessions: NameID, su formato y SessionIndex del login, para armar el
 *   LogoutRequest y para encontrar las sesiones que cierra el IdP.
 *
 * Idempotente: IF NOT EXISTS y columnas con addColumn.
 */
async function addColumn(c: Client, sql: string): Promise<void> {
  try {
    await c.execute(sql);
  } catch (err) {
    if (!/duplicate column/i.test(String(err))) throw err;
  }
}

export default {
  id: '20261208_0447_saml_slo',
  up: async (c) => {
    await addColumn(c, 'ALTER TABLE saml_connections ADD COLUMN idp_slo_url TEXT');
    await c.execute(`CREATE TABLE IF NOT EXISTS saml_sp_keys (
      team_id TEXT PRIMARY KEY,
      private_key TEXT NOT NULL,
      cert TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`);
    await addColumn(c, "ALTER TABLE saml_requests ADD COLUMN kind TEXT NOT NULL DEFAULT 'login'");
    await addColumn(c, 'ALTER TABLE saml_tickets ADD COLUMN name_id TEXT');
    await addColumn(c, 'ALTER TABLE saml_tickets ADD COLUMN name_id_format TEXT');
    await addColumn(c, 'ALTER TABLE saml_tickets ADD COLUMN session_index TEXT');
    await addColumn(c, 'ALTER TABLE user_sessions ADD COLUMN sso_name_id TEXT');
    await addColumn(c, 'ALTER TABLE user_sessions ADD COLUMN sso_name_id_format TEXT');
    await addColumn(c, 'ALTER TABLE user_sessions ADD COLUMN sso_session_index TEXT');
    await c.execute('CREATE INDEX IF NOT EXISTS idx_user_sessions_sso ON user_sessions(sso_team_id, sso_name_id)');
  },
} satisfies Migration;
