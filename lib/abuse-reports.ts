/**
 * "Reportar abuso" en el pie de los emails de Sign y de Send a quien los recibe. Server-only.
 *
 * El link lleva un token firmado (HMAC) con el workspace, la app y la pieza: nadie puede reportar a un workspace que
 * no le escribió. La página /<locale>/report-abuse lo guarda sin pedir cuenta. Un reporte por persona (hash de la IP)
 * y workspace; cuando llegan ABUSE_REPORT_PAUSE_AT (3) de personas distintas en 30 días, el correo de salida del
 * workspace queda en pausa (lib/outbound-guard.ts) y el staff recibe un aviso, una vez.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { getDb } from './db';
import { rateLimit } from './rate-limit';

export interface AbuseReportTag {
  /** Workspace (id del owner) que mandó el email. */
  ownerId: string;
  /** 'sign' | 'send'. */
  source: string;
  /** Sobre, link o pieza (para que el staff lo encuentre). */
  ref?: string | null;
}

function secret(): string | null {
  return process.env.ABUSE_REPORT_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim() || null;
}

function sign(payload: string, key: string): string {
  return createHmac('sha256', key).update(`abuse-report:${payload}`).digest('base64url').slice(0, 32);
}

export function abuseReportToken(tag: AbuseReportTag): string | null {
  const key = secret();
  if (!key) return null;
  const payload = Buffer.from([tag.ownerId, tag.source, tag.ref ?? ''].join('|'), 'utf8').toString('base64url');
  return `${payload}.${sign(payload, key)}`;
}

export function readAbuseReportToken(token: string | null | undefined): AbuseReportTag | null {
  const key = secret();
  if (!key || !token || token.length > 600) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const want = Buffer.from(sign(payload, key));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const [ownerId, source, ref] = Buffer.from(payload, 'base64url').toString('utf8').split('|');
  if (!ownerId || !source) return null;
  return { ownerId, source, ref: ref || null };
}

/** Link absoluto a la página de reporte, o null si el servidor no tiene con qué firmarlo. */
export function abuseReportUrl(locale: string, tag: AbuseReportTag): string | null {
  const token = abuseReportToken(tag);
  if (!token) return null;
  const base = (process.env.NEXTAUTH_URL || 'https://zerosoft.ai').replace(/\/$/, '');
  const lang = locale === 'es' || locale === 'pt' ? locale : 'en';
  return `${base}/${lang}/report-abuse?t=${encodeURIComponent(token)}`;
}

const FOOTER = {
  en: { lead: 'Not expecting this email?', link: 'Report abuse' },
  es: { lead: '¿No esperabas este email?', link: 'Reportar abuso' },
  pt: { lead: 'Não esperava este e-mail?', link: 'Denunciar abuso' },
} as const;

/** El pie del email: el texto plano y la nota HTML (ya escapada) para renderBrandedHtml. null sin link. */
export function abuseFooter(locale: string, tag: AbuseReportTag): { text: string; html: string } | null {
  const url = abuseReportUrl(locale, tag);
  if (!url) return null;
  const c = FOOTER[locale === 'es' || locale === 'pt' ? locale : 'en'];
  const href = url.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  return {
    text: `${c.lead} ${c.link}: ${url}`,
    html: `${c.lead} <a href="${href}" style="color:#888888;">${c.link}</a>`,
  };
}

export function abuseReportPauseAt(): number {
  const n = Number(process.env.ABUSE_REPORT_PAUSE_AT);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 3;
}

function reporterHash(ip: string): string {
  return createHash('sha256').update(`${secret() ?? ''}:${ip}`).digest('hex').slice(0, 32);
}

export type AbuseReportResult = { ok: true; paused: boolean } | { ok: false; error: 'invalid' | 'rate_limited' };

/** Guarda un reporte (una vez por persona y workspace) y, con varios, pausa el correo de salida del workspace. */
export async function recordAbuseReport(input: { token: string | null | undefined; ip: string; reason?: string | null }, now = Date.now()): Promise<AbuseReportResult> {
  const tag = readAbuseReportToken(input.token);
  if (!tag) return { ok: false, error: 'invalid' };
  const reporter = reporterHash(input.ip || 'unknown');
  if (!(await rateLimit(`abuse-report:${reporter}`, 10, 3600)).ok) return { ok: false, error: 'rate_limited' };
  const db = getDb();
  const owner = (await db.prepare('SELECT email FROM users WHERE id = ?').get(tag.ownerId)) as { email: string } | undefined;
  // El workspace ya no existe: no hay nada que pausar, pero se le agradece igual.
  if (!owner) return { ok: true, paused: false };
  await db
    .prepare(
      `INSERT INTO abuse_reports (id, owner_id, source, ref, reporter_hash, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(owner_id, reporter_hash) DO UPDATE SET reason = CASE WHEN excluded.reason != '' THEN excluded.reason ELSE abuse_reports.reason END`,
    )
    .run(`abr_${randomBytes(9).toString('base64url')}`, tag.ownerId, tag.source.slice(0, 20), (tag.ref ?? '').slice(0, 80) || null, reporter, (input.reason ?? '').trim().slice(0, 1000), new Date(now).toISOString());
  const count = (await db
    .prepare('SELECT COUNT(*) AS n FROM abuse_reports WHERE owner_id = ? AND created_at > ?')
    .get(tag.ownerId, new Date(now - 30 * 86_400_000).toISOString())) as { n: number };
  if (Number(count.n) < abuseReportPauseAt()) return { ok: true, paused: false };
  const { alertStaff, pauseOutbound } = await import('./outbound-guard');
  const paused = await pauseOutbound(tag.ownerId, 'abuse_reports', now);
  if (paused) await alertStaff({ ownerId: tag.ownerId, ownerEmail: owner.email, reason: 'abuse_reports', count: Number(count.n), source: tag.source }).catch(() => undefined);
  return { ok: true, paused };
}

export interface AbuseReportRow {
  ownerId: string;
  email: string;
  source: string;
  reports: number;
  lastAt: string;
  lastReason: string;
}

/** Para Admin › Abuso: workspaces reportados, el más reciente primero. */
export async function listAbuseReports(limit = 50): Promise<AbuseReportRow[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT r.owner_id, u.email, MAX(r.source) AS source, COUNT(*) AS n, MAX(r.created_at) AS last_at,
              (SELECT reason FROM abuse_reports x WHERE x.owner_id = r.owner_id AND x.reason != '' ORDER BY x.created_at DESC LIMIT 1) AS last_reason
       FROM abuse_reports r JOIN users u ON u.id = r.owner_id
       GROUP BY r.owner_id ORDER BY last_at DESC LIMIT ?`,
    )
    .all(limit)) as Array<{ owner_id: string; email: string; source: string; n: number; last_at: string; last_reason: string | null }>;
  return rows.map((r) => ({ ownerId: r.owner_id, email: r.email, source: r.source, reports: Number(r.n), lastAt: r.last_at, lastReason: r.last_reason ?? '' }));
}
