/**
 * Cuentas suspendidas por el staff (abuso). Server-only.
 *
 * Una cuenta suspendida (`users.suspended_at`):
 * - no entra por ningún método (lib/auth.ts) y sus sesiones dejan de valer (sessionState, lib/account-security.ts);
 * - sus API keys y conexiones del MCP no sirven (lib/api-auth.ts, lib/mcp/caller.ts);
 * - su workspace no se abre para nadie (resolveWorkspace, lib/teams.ts) y sus páginas públicas (links de Sign y de
 *   Send, forms, reservas, links cortos) responden como si no existieran.
 *
 * El chequeo de la sesión no cuesta lecturas: la fila del usuario ya se lee entera en cada pedido. Para las páginas
 * públicas (que no traen la fila del dueño) `ownerSuspended` guarda la respuesta un minuto en memoria: a lo sumo una
 * lectura por dueño por minuto y por instancia, y nunca una escritura.
 */
import { getDb, normalizeEmail } from './db';

export function isSuspended(user: { suspended_at?: string | null } | null | undefined): boolean {
  return Boolean(user?.suspended_at);
}

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { suspended: boolean; at: number }>();

/** ¿El dueño de este workspace (o esta persona) está suspendido? Cacheado un minuto por instancia. */
export async function ownerSuspended(ownerId: string | null | undefined, now = Date.now()): Promise<boolean> {
  if (!ownerId) return false;
  const hit = cache.get(ownerId);
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.suspended;
  let suspended = false;
  try {
    const row = (await getDb().prepare('SELECT suspended_at FROM users WHERE id = ?').get(ownerId)) as { suspended_at: string | null } | undefined;
    suspended = Boolean(row?.suspended_at);
  } catch (err) {
    // Una base sin la columna todavía (deploy antes de la migración): nadie está suspendido.
    if (!/no such column/i.test(String(err))) throw err;
  }
  if (cache.size > 10_000) cache.clear();
  cache.set(ownerId, { suspended, at: now });
  return suspended;
}

/** Olvida lo cacheado (al suspender o reactivar desde esta instancia, y en los tests). */
export function forgetSuspension(ownerId?: string): void {
  if (ownerId) cache.delete(ownerId);
  else cache.clear();
}

export interface SuspendedAccount {
  id: string;
  email: string;
  name: string | null;
  suspendedAt: string;
  reason: string;
}

export type SuspendError = 'not_found' | 'self' | 'already' | 'not_suspended';

/** Una cuenta por email (normalizado) o id. */
export async function findAccount(target: string): Promise<{ id: string; email: string; suspended_at: string | null } | undefined> {
  const clean = target.trim();
  if (!clean) return undefined;
  const db = getDb();
  if (clean.includes('@')) {
    const email = normalizeEmail(clean);
    return (await db
      .prepare('SELECT id, email, suspended_at FROM users WHERE email_norm = ? OR (email_norm IS NULL AND lower(email) = ?) ORDER BY created_at LIMIT 1')
      .get(email, email)) as { id: string; email: string; suspended_at: string | null } | undefined;
  }
  return (await db.prepare('SELECT id, email, suspended_at FROM users WHERE id = ?').get(clean)) as { id: string; email: string; suspended_at: string | null } | undefined;
}

/**
 * Suspende una cuenta (por email o id). Cierra todas sus sesiones y anula, sin avisarle a nadie por email, los sobres
 * de Sign que su workspace o ella tenían enviados. Queda en el registro de seguridad con quién lo hizo.
 */
export async function suspendAccount(input: { target: string; reason: string; staffId: string }, now = new Date()): Promise<{ ok: true; userId: string; voided: number } | { ok: false; error: SuspendError }> {
  const user = await findAccount(input.target);
  if (!user) return { ok: false, error: 'not_found' };
  if (user.id === input.staffId) return { ok: false, error: 'self' };
  if (user.suspended_at) return { ok: false, error: 'already' };
  const db = getDb();
  const ts = now.toISOString();
  const reason = input.reason.trim().slice(0, 500);
  const res = await db
    .prepare('UPDATE users SET suspended_at = ?, suspended_reason = ?, sessions_revoked_at = ? WHERE id = ? AND suspended_at IS NULL')
    .run(ts, reason, ts, user.id);
  if (!res.changes) return { ok: false, error: 'already' };
  forgetSuspension(user.id);
  await db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(ts, user.id);
  const voided = await voidSignEnvelopesQuietly(user.id, input.staffId, ts);
  const { recordSecurityEvent } = await import('./account-security');
  await recordSecurityEvent({ userId: input.staffId, action: 'account.suspended', target: user.id, meta: { voided } });
  return { ok: true, userId: user.id, voided };
}

/** Reactiva una cuenta. Sus sesiones siguen cerradas (vuelve a entrar) y los sobres anulados no vuelven. */
export async function unsuspendAccount(input: { target: string; staffId: string }): Promise<{ ok: true; userId: string } | { ok: false; error: SuspendError }> {
  const user = await findAccount(input.target);
  if (!user) return { ok: false, error: 'not_found' };
  if (!user.suspended_at) return { ok: false, error: 'not_suspended' };
  await getDb().prepare('UPDATE users SET suspended_at = NULL, suspended_reason = NULL WHERE id = ?').run(user.id);
  forgetSuspension(user.id);
  const { recordSecurityEvent } = await import('./account-security');
  await recordSecurityEvent({ userId: input.staffId, action: 'account.unsuspended', target: user.id });
  return { ok: true, userId: user.id };
}

/**
 * Anula los sobres enviados del workspace de la persona y los que ella mandó en otros, sin emails: a quien los
 * recibió no le llega nada más de esta cuenta. Cada uno deja su evento 'voided' en el historial del sobre.
 */
async function voidSignEnvelopesQuietly(userId: string, staffId: string, ts: string): Promise<number> {
  const db = getDb();
  let rows: Array<{ id: string }>;
  try {
    rows = (await db.prepare("SELECT id FROM sign_envelopes WHERE (workspace_id = ? OR created_by = ?) AND status = 'sent'").all(userId, userId)) as Array<{ id: string }>;
  } catch (err) {
    if (/no such table/i.test(String(err))) return 0;
    throw err;
  }
  let voided = 0;
  for (const { id } of rows) {
    const res = await db
      .prepare("UPDATE sign_envelopes SET status = 'voided', voided_at = ?, void_reason = 'Account suspended', updated_at = ? WHERE id = ? AND status = 'sent'")
      .run(ts, ts, id);
    if (!res.changes) continue;
    voided++;
    await db
      .prepare('INSERT INTO sign_events (id, envelope_id, recipient_id, actor_id, kind, ip, user_agent, detail, created_at) VALUES (?, ?, NULL, ?, ?, \'\', \'\', ?, ?)')
      .run(`sev_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`, id, staffId, 'voided', JSON.stringify({ reason: 'Account suspended', quiet: true }), ts);
  }
  return voided;
}

export async function listSuspendedAccounts(limit = 200): Promise<SuspendedAccount[]> {
  const rows = (await getDb()
    .prepare('SELECT id, email, name, suspended_at, suspended_reason FROM users WHERE suspended_at IS NOT NULL ORDER BY suspended_at DESC LIMIT ?')
    .all(limit)) as Array<{ id: string; email: string; name: string | null; suspended_at: string; suspended_reason: string | null }>;
  return rows.map((r) => ({ id: r.id, email: r.email, name: r.name, suspendedAt: r.suspended_at, reason: r.suspended_reason ?? '' }));
}
