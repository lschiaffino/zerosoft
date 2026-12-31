/**
 * Server-only: guarda el origen de una cuenta nueva (ver lib/signup-source.ts). Aparte porque el banner de cookies
 * (cliente) importa lib/signup-source.ts y la base (fs) no puede entrar al bundle del navegador.
 */
import { getDb } from './db';
import { SIGNUP_WINDOW_MS, parseSourceCookie } from './signup-source';

/** Guarda el origen de una cuenta nueva, una sola vez (lo primero que llegó queda). Devuelve si lo guardó. */
export async function recordSignupSource(userId: string, raw: string | undefined | null, now = Date.now()): Promise<boolean> {
  const src = parseSourceCookie(raw);
  if (!src || !userId) return false;
  const db = getDb();
  const user = (await db.prepare('SELECT created_at FROM users WHERE id = ?').get(userId)) as { created_at: string | null } | undefined;
  if (!user) return false;
  const created = user.created_at ? Date.parse(user.created_at.includes('T') ? user.created_at : `${user.created_at.replace(' ', 'T')}Z`) : NaN;
  if (!Number.isFinite(created) || now - created > SIGNUP_WINDOW_MS) return false;
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO user_signup_source (user_id, referrer, utm_source, utm_medium, utm_campaign, utm_term, utm_content, click_id, ref, landing, first_seen_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(userId, src.referrer, src.utmSource, src.utmMedium, src.utmCampaign, src.utmTerm, src.utmContent, src.clickId, src.ref, src.landing, src.firstSeenAt, new Date(now).toISOString());
  return res.changes === 1;
}
