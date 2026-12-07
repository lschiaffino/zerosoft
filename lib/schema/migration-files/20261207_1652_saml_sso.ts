import type { Client } from '@libsql/client';
import type { Migration } from '../migrations';

/**
 * SAML 2.0 SSO (ee/saml):
 * - saml_connections: el IdP de cada workspace (entityID, URL de SSO, certificados), si está
 *   prendido y si exige SSO a los miembros de sus dominios.
 * - saml_domains: dominios probados por DNS (TXT). Un dominio es de un solo workspace: el IdP de
 *   un workspace solo vale para emails de dominios que ese workspace probó que controla.
 * - saml_requests: cada AuthnRequest (id, workspace, hash del nonce del navegador que lo empezó),
 *   de un solo uso. saml_assertions: ids de assertions ya recibidas (anti-replay) hasta que vencen.
 * - saml_tickets: el puente de un solo uso entre el ACS y la sesión de NextAuth (sha256).
 * - teams.sso_required_domains: dominios a los que el workspace exige SSO (null = no exige);
 *   lo lee lib/session.ts en cada pedido sin otra consulta.
 * - user_sessions.sso_team_id: la sesión entró por el SAML de ese workspace.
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
  id: '20261207_1652_saml_sso',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS saml_connections (
      team_id TEXT PRIMARY KEY,
      idp_entity_id TEXT NOT NULL,
      idp_sso_url TEXT NOT NULL,
      idp_certs TEXT NOT NULL DEFAULT '[]',
      metadata_url TEXT,
      enabled INTEGER NOT NULL DEFAULT 0,
      enforce INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL
    )`);
    await c.execute(`CREATE TABLE IF NOT EXISTS saml_domains (
      domain TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      verified_at TEXT NOT NULL,
      verified_by TEXT NOT NULL
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_saml_domains_team ON saml_domains(team_id)');
    await c.execute(`CREATE TABLE IF NOT EXISTS saml_requests (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      browser_hash TEXT NOT NULL,
      return_to TEXT,
      locale TEXT NOT NULL DEFAULT 'en',
      created_at_ms INTEGER NOT NULL,
      consumed_at_ms INTEGER
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_saml_requests_created ON saml_requests(created_at_ms)');
    await c.execute(`CREATE TABLE IF NOT EXISTS saml_assertions (
      key TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      expires_at_ms INTEGER NOT NULL
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_saml_assertions_expires ON saml_assertions(expires_at_ms)');
    await c.execute(`CREATE TABLE IF NOT EXISTS saml_tickets (
      ticket_hash TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at_ms INTEGER NOT NULL,
      used_at_ms INTEGER
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_saml_tickets_created ON saml_tickets(created_at_ms)');
    await addColumn(c, 'ALTER TABLE teams ADD COLUMN sso_required_domains TEXT');
    await addColumn(c, 'ALTER TABLE user_sessions ADD COLUMN sso_team_id TEXT');
  },
} satisfies Migration;
