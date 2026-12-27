/**
 * Límites de email que sale a nombre de un workspace hacia personas de afuera (prevención de abuso). Server-only.
 *
 * Lo aplica sendEmail (lib/email.ts) a todo envío que lleva `outbound` (la app dice de qué workspace es):
 * - Workspace suspendido (lib/account-suspension.ts) o con el correo de salida en pausa: no sale nada.
 * - Tope diario de envíos a destinatarios de afuera (los de adentro del workspace no cuentan). Los workspaces nuevos
 *   (los primeros OUTBOUND_NEW_DAYS días, salvo que el staff los marque de confianza) tienen uno chico; el resto,
 *   uno alto. Los recordatorios cuentan.
 * - Volumen raro (en los envíos que lo piden, `detect`: Sign): muchos dominios distintos en pocas horas, o el mismo
 *   documento a muchas empresas distintas. El workspace queda en pausa solo y el staff recibe un aviso
 *   (COST_REPORT_EMAIL), una vez por pausa.
 *
 * Cada envío a alguien de afuera deja una fila en outbound_mail_log (solo el dominio). Primero se reserva la fila y
 * después se cuenta: dos envíos a la vez no pasan juntos el tope. Si el email no sale, la reserva se borra.
 */
import { randomBytes } from 'crypto';
import { getDb } from './db';
import { ownerSuspended } from './account-suspension';
import { isE2eTestEnv } from './e2e-env';

export interface OutboundTag {
  /** Workspace (id del owner) a nombre del cual sale el email. */
  ownerId: string;
  /** App que lo manda ('sign', 'send', ...). */
  source: string;
  /** El documento o la pieza que se manda (hash del PDF, plantilla): para notar el mismo envío a muchas empresas. */
  docKey?: string | null;
  /**
   * Mirar el volumen raro después del envío (y pausar). Solo lo piden los envíos que el workspace dispara hacia gente
   * elegida por él (Sign): un form o un flujo que contesta a quien escribió llega a muchos dominios sin ser abuso.
   */
  detect?: boolean;
}

export type OutboundBlock = 'suspended' | 'paused' | 'cap';

function envInt(name: string, fallback: number, min = 0): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= min ? Math.floor(n) : fallback;
}

/** Los números, configurables por variables de entorno. */
export function outboundLimits() {
  return {
    /** Días que un workspace cuenta como nuevo. */
    newDays: envInt('OUTBOUND_NEW_DAYS', 7),
    /** Envíos a personas de afuera por día (24 h corridas) de un workspace nuevo. */
    newDailyCap: envInt('OUTBOUND_NEW_DAILY_CAP', 20, 1),
    /** Lo mismo para el resto. */
    dailyCap: envInt('OUTBOUND_DAILY_CAP', 1000, 1),
    /** Dominios distintos en la ventana corta que pausan el workspace. */
    flagDomains: envInt('OUTBOUND_FLAG_DOMAINS', 40, 2),
    flagWindowHours: envInt('OUTBOUND_FLAG_WINDOW_HOURS', 6, 1),
    /** Dominios distintos que reciben el mismo documento en 24 h y pausan el workspace. */
    flagDocDomains: envInt('OUTBOUND_FLAG_DOC_DOMAINS', 25, 2),
  };
}

/**
 * ¿Los topes y la detección corren para este workspace? En producción siempre. En los tests no tocan a todos (las
 * suites mandan cientos de emails desde workspaces recién creados): vitest los prende con OUTBOUND_GUARD=on y el e2e
 * solo para las cuentas del dominio E2E_OUTBOUND_GUARD_DOMAIN. OUTBOUND_GUARD=off los apaga (un self-host que no
 * los quiere). La pausa y la suspensión valen siempre.
 */
export function limitsApply(ownerEmail: string | null | undefined): boolean {
  if (process.env.OUTBOUND_GUARD === 'off') return false;
  if (!isE2eTestEnv()) return true;
  if (process.env.OUTBOUND_GUARD === 'on') return true;
  const domain = process.env.E2E_OUTBOUND_GUARD_DOMAIN?.trim().toLowerCase();
  return Boolean(domain) && (ownerEmail ?? '').toLowerCase().endsWith(domain!);
}

export function emailDomain(address: string): string {
  return (address.split('@')[1] ?? '').trim().toLowerCase().replace(/>$/, '');
}

interface OwnerFacts {
  email: string;
  createdAt: string;
  pausedAt: string | null;
  pausedReason: string | null;
  resumedAt: string | null;
  trustedAt: string | null;
}

async function ownerFacts(ownerId: string): Promise<OwnerFacts | null> {
  const row = (await getDb()
    .prepare(
      `SELECT u.email, u.created_at, s.paused_at, s.paused_reason, s.resumed_at, s.trusted_at
       FROM users u LEFT JOIN outbound_mail_state s ON s.owner_id = u.id WHERE u.id = ?`,
    )
    .get(ownerId)) as { email: string; created_at: string; paused_at: string | null; paused_reason: string | null; resumed_at: string | null; trusted_at: string | null } | undefined;
  if (!row) return null;
  return { email: row.email, createdAt: row.created_at, pausedAt: row.paused_at, pausedReason: row.paused_reason, resumedAt: row.resumed_at, trustedAt: row.trusted_at };
}

/** Fecha de SQLite ("YYYY-MM-DD HH:MM:SS", UTC) o ISO, en ms. */
function parseUtc(v: string): number {
  return Date.parse(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v) ? `${v.replace(' ', 'T')}Z` : v);
}

/** ¿Workspace nuevo (sin el visto bueno del staff)? */
export function isNewWorkspace(facts: Pick<OwnerFacts, 'createdAt' | 'trustedAt'>, now = Date.now()): boolean {
  if (facts.trustedAt) return false;
  const created = parseUtc(facts.createdAt);
  return !Number.isFinite(created) || now - created < outboundLimits().newDays * 86_400_000;
}

/** ¿Es alguien del workspace (el owner o un miembro)? A esa gente se le escribe sin tope. */
export async function isInternalRecipient(ownerId: string, address: string): Promise<boolean> {
  const email = address.trim().toLowerCase();
  const row = (await getDb()
    .prepare(
      `SELECT 1 AS x FROM users u WHERE (u.email_norm = ? OR lower(u.email) = ?)
         AND (u.id = ? OR u.id IN (SELECT m.user_id FROM team_members m JOIN teams t ON t.id = m.team_id WHERE t.owner_id = ? AND m.role != 'guest'))
       LIMIT 1`,
    )
    .get(email, email, ownerId, ownerId)) as { x: number } | undefined;
  return Boolean(row);
}

function windowStart(now: number, hours: number, resumedAt: string | null): string {
  const start = now - hours * 3_600_000;
  const resumed = resumedAt ? parseUtc(resumedAt) : NaN;
  return new Date(Number.isFinite(resumed) && resumed > start ? resumed : start).toISOString();
}

export interface OutboundStanding {
  blocked: Exclude<OutboundBlock, 'cap'> | null;
  /** Cuántos envíos a personas de afuera le quedan hoy (Infinity si los topes no corren). */
  remaining: number;
  cap: number;
  isNew: boolean;
}

/** Cómo está el workspace hoy, para avisar antes de mandar (enviar un sobre, recordar, envío masivo). */
export async function outboundStanding(ownerId: string, now = Date.now()): Promise<OutboundStanding> {
  const facts = await ownerFacts(ownerId);
  const limits = outboundLimits();
  if (!facts) return { blocked: null, remaining: Infinity, cap: limits.dailyCap, isNew: false };
  const isNew = isNewWorkspace(facts, now);
  const cap = isNew ? limits.newDailyCap : limits.dailyCap;
  if (await ownerSuspended(ownerId)) return { blocked: 'suspended', remaining: 0, cap, isNew };
  if (facts.pausedAt) return { blocked: 'paused', remaining: 0, cap, isNew };
  if (!limitsApply(facts.email)) return { blocked: null, remaining: Infinity, cap, isNew };
  const used = (await getDb()
    .prepare('SELECT COUNT(*) AS n FROM outbound_mail_log WHERE owner_id = ? AND sent_at > ?')
    .get(ownerId, new Date(now - 86_400_000).toISOString())) as { n: number };
  return { blocked: null, remaining: Math.max(0, cap - Number(used.n)), cap, isNew };
}

/** ¿Cuántos de estos destinatarios son de afuera del workspace? */
export async function countExternal(ownerId: string, addresses: string[]): Promise<number> {
  let n = 0;
  for (const a of new Set(addresses.map((x) => x.trim().toLowerCase()))) if (!(await isInternalRecipient(ownerId, a))) n++;
  return n;
}

/**
 * Antes de que salga un email: reserva su lugar en el tope del día. `id` null = no cuenta (alguien de adentro, o los
 * topes no corren para este workspace).
 */
export async function reserveOutbound(tag: OutboundTag, to: string, now = Date.now()): Promise<{ ok: true; id: string | null } | { ok: false; reason: OutboundBlock }> {
  if (await ownerSuspended(tag.ownerId)) return { ok: false, reason: 'suspended' };
  const facts = await ownerFacts(tag.ownerId);
  if (!facts) return { ok: true, id: null };
  if (facts.pausedAt) return { ok: false, reason: 'paused' };
  if (await isInternalRecipient(tag.ownerId, to)) return { ok: true, id: null };
  if (!limitsApply(facts.email)) return { ok: true, id: null };
  const limits = outboundLimits();
  const cap = isNewWorkspace(facts, now) ? limits.newDailyCap : limits.dailyCap;
  const db = getDb();
  const id = `obm_${randomBytes(9).toString('base64url')}`;
  await db
    .prepare('INSERT INTO outbound_mail_log (id, owner_id, source, domain, doc_key, sent_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, tag.ownerId, tag.source.slice(0, 40), emailDomain(to).slice(0, 253), tag.docKey ? String(tag.docKey).slice(0, 128) : null, new Date(now).toISOString());
  const used = (await db
    .prepare('SELECT COUNT(*) AS n FROM outbound_mail_log WHERE owner_id = ? AND sent_at > ?')
    .get(tag.ownerId, new Date(now - 86_400_000).toISOString())) as { n: number };
  if (Number(used.n) > cap) {
    await releaseOutbound(id);
    return { ok: false, reason: 'cap' };
  }
  return { ok: true, id };
}

/** El email reservado no salió: no cuenta. */
export async function releaseOutbound(id: string | null): Promise<void> {
  if (!id) return;
  await getDb().prepare('DELETE FROM outbound_mail_log WHERE id = ?').run(id).catch(() => undefined);
}

/**
 * Después de un envío que contó: ¿el volumen es raro? Si sí, pausa el correo de salida del workspace y avisa al
 * staff (una vez por pausa). Devuelve si lo pausó ahora.
 */
export async function checkUnusualVolume(tag: OutboundTag, now = Date.now()): Promise<boolean> {
  if (!tag.detect) return false;
  const facts = await ownerFacts(tag.ownerId);
  if (!facts || facts.pausedAt || !limitsApply(facts.email)) return false;
  const limits = outboundLimits();
  const db = getDb();
  const domains = (await db
    .prepare('SELECT COUNT(DISTINCT domain) AS n FROM outbound_mail_log WHERE owner_id = ? AND sent_at > ?')
    .get(tag.ownerId, windowStart(now, limits.flagWindowHours, facts.resumedAt))) as { n: number };
  let reason: string | null = Number(domains.n) >= limits.flagDomains ? 'volume_domains' : null;
  let count = Number(domains.n);
  if (!reason && tag.docKey) {
    const doc = (await db
      .prepare('SELECT COUNT(DISTINCT domain) AS n FROM outbound_mail_log WHERE owner_id = ? AND doc_key = ? AND sent_at > ?')
      .get(tag.ownerId, String(tag.docKey).slice(0, 128), windowStart(now, 24, facts.resumedAt))) as { n: number };
    if (Number(doc.n) >= limits.flagDocDomains) {
      reason = 'volume_same_document';
      count = Number(doc.n);
    }
  }
  if (!reason) return false;
  const paused = await pauseOutbound(tag.ownerId, reason, now);
  if (paused) await alertStaff({ ownerId: tag.ownerId, ownerEmail: facts.email, reason, count, source: tag.source }).catch(() => undefined);
  return paused;
}

/** Pone en pausa el correo de salida del workspace. Devuelve si cambió (la primera vez: el claim del aviso). */
export async function pauseOutbound(ownerId: string, reason: string, now = Date.now()): Promise<boolean> {
  const ts = new Date(now).toISOString();
  const res = await getDb()
    .prepare(
      `INSERT INTO outbound_mail_state (owner_id, paused_at, paused_reason, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(owner_id) DO UPDATE SET paused_at = excluded.paused_at, paused_reason = excluded.paused_reason, updated_at = excluded.updated_at
       WHERE outbound_mail_state.paused_at IS NULL`,
    )
    .run(ownerId, ts, reason.slice(0, 60), ts);
  return res.changes > 0;
}

/** El staff la reanuda: lo que se contó antes de ahora no vuelve a pausarla. */
export async function resumeOutbound(ownerId: string, now = Date.now()): Promise<boolean> {
  const ts = new Date(now).toISOString();
  const res = await getDb()
    .prepare('UPDATE outbound_mail_state SET paused_at = NULL, paused_reason = NULL, resumed_at = ?, updated_at = ? WHERE owner_id = ? AND paused_at IS NOT NULL')
    .run(ts, ts, ownerId);
  return res.changes > 0;
}

/** El staff marca un workspace de confianza: deja de tener el tope de los nuevos (o lo vuelve a tener). */
export async function setOutboundTrusted(ownerId: string, trusted: boolean, now = Date.now()): Promise<void> {
  const ts = new Date(now).toISOString();
  await getDb()
    .prepare(
      `INSERT INTO outbound_mail_state (owner_id, trusted_at, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(owner_id) DO UPDATE SET trusted_at = excluded.trusted_at, updated_at = excluded.updated_at`,
    )
    .run(ownerId, trusted ? ts : null, ts);
}

export interface PausedWorkspace {
  ownerId: string;
  email: string;
  pausedAt: string;
  reason: string;
}

export async function listPausedWorkspaces(limit = 200): Promise<PausedWorkspace[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT s.owner_id, u.email, s.paused_at, s.paused_reason FROM outbound_mail_state s JOIN users u ON u.id = s.owner_id
       WHERE s.paused_at IS NOT NULL ORDER BY s.paused_at DESC LIMIT ?`,
    )
    .all(limit)) as Array<{ owner_id: string; email: string; paused_at: string; paused_reason: string | null }>;
  return rows.map((r) => ({ ownerId: r.owner_id, email: r.email, pausedAt: r.paused_at, reason: r.paused_reason ?? '' }));
}

/** Cron horario: borra las filas de más de 30 días (el tope y la detección miran a lo sumo 24 h). */
export async function pruneOutboundLog(now = Date.now()): Promise<number> {
  const res = await getDb().prepare('DELETE FROM outbound_mail_log WHERE sent_at < ?').run(new Date(now - 30 * 86_400_000).toISOString());
  return res.changes;
}

/** Destinatarios de los avisos al staff: COST_REPORT_EMAIL (separados por coma), como el informe de gasto. */
export function staffAlertRecipients(): string[] {
  return (process.env.COST_REPORT_EMAIL ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
}

const REASON_TEXT: Record<string, string> = {
  volume_domains: 'many different recipient domains in a short window',
  volume_same_document: 'the same document going to many unrelated domains',
  abuse_reports: 'several abuse reports from recipients',
};

/** Un aviso al staff por pausa automática. Nunca tira. */
export async function alertStaff(a: { ownerId: string; ownerEmail: string; reason: string; count: number; source: string }): Promise<void> {
  const to = staffAlertRecipients();
  if (!to.length) return;
  const { appSender, sendEmail } = await import('./email');
  const base = (process.env.NEXTAUTH_URL || 'https://zerosoft.ai').replace(/\/$/, '');
  const why = REASON_TEXT[a.reason] ?? a.reason;
  const subject = `[zerosoft] Outbound mail paused for a workspace (${a.reason})`;
  const text = [
    'Outbound mail was paused automatically for a workspace.',
    '',
    `Workspace owner: ${a.ownerEmail} (${a.ownerId})`,
    `Why: ${why} (${a.count})`,
    `App: ${a.source}`,
    '',
    `Review it, suspend the account or resume its mail: ${base}/en/app/settings/abuse`,
  ].join('\n');
  for (const address of to) {
    await sendEmail({ to: address, from: appSender(), subject, text, idempotencyKey: `outbound-pause/${a.ownerId}/${a.reason}/${Math.floor(Date.now() / 60_000)}/${address}` }).catch(() => undefined);
  }
}
