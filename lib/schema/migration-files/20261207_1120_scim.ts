import type { Migration } from '../migrations';

/**
 * SCIM 2.0 (ee/scim): tokens por workspace (guardados como sha256, se ven una
 * sola vez) y la ficha SCIM de cada persona (id estable para el IdP, userName,
 * externalId y nombres tal como los manda Okta o Entra). La membresía real
 * sigue en team_members: la ficha solo apunta a la cuenta. Idempotente.
 */
export default {
  id: '20261207_1120_scim',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS scim_tokens (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      token_hash TEXT NOT NULL UNIQUE,
      prefix TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_used_at TEXT,
      revoked_at TEXT,
      revoked_by TEXT
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_scim_tokens_team ON scim_tokens(team_id)');
    await c.execute(`CREATE TABLE IF NOT EXISTS scim_users (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      email TEXT,
      external_id TEXT,
      given_name TEXT,
      family_name TEXT,
      display_name TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (team_id, user_id)
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_scim_users_team_name ON scim_users(team_id, user_name)');
  },
} satisfies Migration;
