import type { Migration } from '../migrations';

/**
 * De dónde llegó cada cuenta nueva (lib/signup-source.ts), con el permiso de la persona: dominio de origen, códigos
 * UTM, `ref`, qué tipo de id de anuncio traía el link y la primera página. Una fila por persona; se va con la cuenta.
 * Aditiva e idempotente.
 */
export default {
  id: '20261231_1700_user_signup_source',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS user_signup_source (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      referrer TEXT NOT NULL DEFAULT '',
      utm_source TEXT NOT NULL DEFAULT '',
      utm_medium TEXT NOT NULL DEFAULT '',
      utm_campaign TEXT NOT NULL DEFAULT '',
      utm_term TEXT NOT NULL DEFAULT '',
      utm_content TEXT NOT NULL DEFAULT '',
      click_id TEXT NOT NULL DEFAULT '',
      ref TEXT NOT NULL DEFAULT '',
      landing TEXT NOT NULL DEFAULT '',
      first_seen_at INTEGER,
      created_at TEXT NOT NULL
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_user_signup_source_created ON user_signup_source(created_at)');
  },
} satisfies Migration;
