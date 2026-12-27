/**
 * Social: el reporte de métricas por email, cada semana o cada mes, como los
 * reportes programados de Hootsuite. A la hora elegida (en la zona de quien
 * lo programó), cada persona elegida recibe publicaciones, impresiones,
 * alcance, interacción, clics y seguidores contra el período anterior, las
 * publicaciones con más interacción y el reparto por red, con el link a la
 * analítica.
 *
 * Período: el semanal cubre los 7 días anteriores al envío; el mensual, el
 * mes calendario anterior. Así dos envíos seguidos no se pisan.
 *
 * Visibilidad: cada destinatario recibe solo las cuentas que ve al momento
 * del envío (lib/social.ts, visibleAccountRows), nunca las de quien lo
 * programó. Quien ya no usa Social o dejó el workspace no recibe nada; si
 * quien lo programó ya no usa Social, el envío no sale para nadie.
 *
 * Quién programa: cualquiera con Social, para sí; un admin de Social elige
 * entre las personas que usan Social. Cambia o frena un envío quien lo creó
 * o un admin.
 *
 * Cada email lleva su baja (lib/social-report-unsub.ts). Darse de baja saca
 * a esa persona del envío; si no queda nadie, el envío se borra.
 *
 * Lo corre /api/cron/tick (cada hora) con claim por fila (compare-and-set
 * sobre next_run_at y claimed_until). Server-only.
 */
import { createTranslator } from 'next-intl';
import { z } from 'zod';
import { getDb, type Db } from './db';
import { appSender, escapeHtml, sendEmail } from './email';
import { siteUrl } from './board-urls';
import { isValidTimeZone } from './user-tz';
import { nextScheduleRun } from './crm-dashboard-schedules';
import { addDays, delta, localDay } from './analytics-kit/period';
import { isSocialAdmin, listSocialPeople, SocialError, socialActorFor, type SocialActor } from './social';
import { socialDashboard, type SocialDashboard } from './social-dashboard';
import { parseReportUnsubscribeToken, reportUnsubscribeHeaders, reportUnsubscribeLinks } from './social-report-unsub';
import enMessages from '../messages/en/social.json';
import esMessages from '../messages/es/social.json';
import ptMessages from '../messages/pt/social.json';

export type ReportFrequency = 'weekly' | 'monthly';

/** Envíos por workspace y personas por envío. */
export const MAX_REPORTS_PER_WORKSPACE = 10;
export const MAX_REPORT_RECIPIENTS = 50;

export const reportInputSchema = z.object({
  frequency: z.enum(['weekly', 'monthly']),
  hour: z.number().int().min(0).max(23),
  weekday: z.number().int().min(0).max(6).default(1),
  monthday: z.number().int().min(1).max(28).default(1),
  timezone: z.string().min(1).max(64),
  recipients: z.array(z.string().min(1).max(200)).min(1).max(MAX_REPORT_RECIPIENTS),
});
export type ReportInput = z.infer<typeof reportInputSchema>;

type MailLocale = 'en' | 'es' | 'pt';
const MESSAGES = { en: enMessages, es: esMessages, pt: ptMessages } as const;
const mailLocale = (l: string | null | undefined): MailLocale => (l === 'es' || l === 'pt' ? l : 'en');

type T = (key: string, values?: Record<string, string | number>) => string;
function translator(locale: MailLocale): T {
  // social.json es el contenido del namespace: se envuelve para que `namespace` lo encuentre.
  return createTranslator({ locale, messages: { social: MESSAGES[locale] } as never, namespace: 'social.analytics.reports.email' as never }) as unknown as T;
}

// ---------- Período ----------

/**
 * Los días (locales, en `tz`) que cubre un envío que sale en `now`: el
 * semanal, los 7 días anteriores; el mensual, el mes calendario anterior.
 */
export function reportPeriod(frequency: ReportFrequency, now: Date, tz: string): { from: string; to: string } {
  const today = localDay(now.getTime(), isValidTimeZone(tz) ? tz : 'UTC');
  if (frequency === 'weekly') return { from: addDays(today, -7), to: addDays(today, -1) };
  const firstThis = `${today.slice(0, 8)}01`;
  const to = addDays(firstThis, -1);
  return { from: `${to.slice(0, 8)}01`, to };
}

// ---------- Filas y DTO ----------

interface ReportRow {
  id: string;
  workspace_id: string;
  created_by: string;
  frequency: ReportFrequency;
  hour: number;
  weekday: number;
  monthday: number;
  timezone: string;
  recipients: string;
  next_run_at: string;
  claimed_until: string | null;
  last_sent_at: string | null;
  last_error: string | null;
  created_at: string;
}

export interface ReportScheduleDto {
  id: string;
  frequency: ReportFrequency;
  hour: number;
  weekday: number;
  monthday: number;
  timezone: string;
  recipients: Array<{ id: string; name: string }>;
  nextRunAt: string;
  lastSentAt: string | null;
  /** Por qué no salió la última vez, o null. */
  lastError: string | null;
  createdBy: { id: string; name: string } | null;
  canEdit: boolean;
}

function recipientIds(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Personas que hoy pueden recibir un reporte de quien pregunta: un admin, todas las que usan Social; el resto, solo sí. */
export async function eligibleRecipients(actor: SocialActor): Promise<Array<{ id: string; name: string }>> {
  const people = await listSocialPeople(actor);
  const pool = isSocialAdmin(actor) ? people : people.filter((p) => p.id === actor.personId);
  return pool.map((p) => ({ id: p.id, name: p.name || p.email }));
}

async function names(actor: SocialActor): Promise<Map<string, string>> {
  return new Map((await listSocialPeople(actor)).map((p) => [p.id, p.name || p.email]));
}

function toDto(r: ReportRow, actor: SocialActor, who: Map<string, string>): ReportScheduleDto {
  return {
    id: r.id,
    frequency: r.frequency,
    hour: Number(r.hour),
    weekday: Number(r.weekday),
    monthday: Number(r.monthday),
    timezone: r.timezone,
    // Quien ya no usa Social no aparece (y no recibe nada).
    recipients: recipientIds(r.recipients)
      .filter((id) => who.has(id))
      .map((id) => ({ id, name: who.get(id)! })),
    nextRunAt: r.next_run_at,
    lastSentAt: r.last_sent_at,
    lastError: r.last_error,
    createdBy: who.has(r.created_by) ? { id: r.created_by, name: who.get(r.created_by)! } : null,
    canEdit: r.created_by === actor.personId || isSocialAdmin(actor),
  };
}

/** Los envíos que la persona ve: un admin, todos; el resto, los que creó y los que le llegan. */
export async function listReports(actor: SocialActor, db: Db = getDb()): Promise<ReportScheduleDto[]> {
  const rows = (await db.prepare('SELECT * FROM social_report_schedules WHERE workspace_id = ? ORDER BY created_at ASC').all(actor.workspaceId)) as ReportRow[];
  const mine = isSocialAdmin(actor) ? rows : rows.filter((r) => r.created_by === actor.personId || recipientIds(r.recipients).includes(actor.personId));
  const who = await names(actor);
  return mine.map((r) => toDto(r, actor, who));
}

async function checkedRecipients(actor: SocialActor, input: ReportInput): Promise<string[]> {
  if (!isValidTimeZone(input.timezone)) throw new SocialError(400, 'invalid_input');
  const recipients = [...new Set(input.recipients)];
  const allowed = new Set((await eligibleRecipients(actor)).map((p) => p.id));
  for (const r of recipients) if (!allowed.has(r)) throw new SocialError(403, 'recipient_not_allowed');
  return recipients;
}

const timing = (i: ReportInput) => ({ frequency: i.frequency, hour: i.hour, weekday: i.weekday, monthday: i.monthday, timezone: i.timezone });

export async function createReport(actor: SocialActor, input: ReportInput, db: Db = getDb(), now = new Date()): Promise<ReportScheduleDto> {
  const recipients = await checkedRecipients(actor, input);
  const n = (await db.prepare('SELECT COUNT(*) AS n FROM social_report_schedules WHERE workspace_id = ?').get(actor.workspaceId)) as { n: number };
  if (Number(n.n) >= MAX_REPORTS_PER_WORKSPACE) throw new SocialError(409, 'too_many');
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO social_report_schedules (id, workspace_id, created_by, frequency, hour, weekday, monthday, timezone, recipients, next_run_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, actor.workspaceId, actor.personId, input.frequency, input.hour, input.weekday, input.monthday, input.timezone, JSON.stringify(recipients), nextScheduleRun(timing(input), now).toISOString(), now.toISOString());
  const row = (await db.prepare('SELECT * FROM social_report_schedules WHERE id = ?').get(id)) as ReportRow;
  return toDto(row, actor, await names(actor));
}

/** El envío si la persona puede cambiarlo o frenarlo: quien lo creó o un admin. Uno ajeno que no le llega no existe para ella. */
async function ownReport(actor: SocialActor, id: string, db: Db): Promise<ReportRow> {
  const row = (await db.prepare('SELECT * FROM social_report_schedules WHERE id = ? AND workspace_id = ?').get(id, actor.workspaceId)) as ReportRow | undefined;
  if (!row) throw new SocialError(404, 'not_found');
  if (row.created_by === actor.personId || isSocialAdmin(actor)) return row;
  throw recipientIds(row.recipients).includes(actor.personId) ? new SocialError(403, 'forbidden') : new SocialError(404, 'not_found');
}

/** Cambia cuándo sale y a quién; el próximo envío se recalcula y el aviso de la última falla se borra. */
export async function updateReport(actor: SocialActor, id: string, input: ReportInput, db: Db = getDb(), now = new Date()): Promise<ReportScheduleDto> {
  await ownReport(actor, id, db);
  const recipients = await checkedRecipients(actor, input);
  await db
    .prepare(
      `UPDATE social_report_schedules SET frequency = ?, hour = ?, weekday = ?, monthday = ?, timezone = ?, recipients = ?, next_run_at = ?, last_error = NULL
       WHERE id = ? AND workspace_id = ?`,
    )
    .run(input.frequency, input.hour, input.weekday, input.monthday, input.timezone, JSON.stringify(recipients), nextScheduleRun(timing(input), now).toISOString(), id, actor.workspaceId);
  const row = (await db.prepare('SELECT * FROM social_report_schedules WHERE id = ?').get(id)) as ReportRow;
  return toDto(row, actor, await names(actor));
}

export async function deleteReport(actor: SocialActor, id: string, db: Db = getDb()): Promise<void> {
  await ownReport(actor, id, db);
  await db.prepare('DELETE FROM social_report_schedules WHERE id = ? AND workspace_id = ?').run(id, actor.workspaceId);
}

/** Baja sin sesión: saca a la persona del envío; sin nadie más, se borra. true si el token sirve (también si ya no estaba). */
export async function unsubscribeFromReport(token: unknown, db: Db = getDb()): Promise<boolean> {
  const parsed = parseReportUnsubscribeToken(token);
  if (!parsed) return false;
  const row = (await db.prepare('SELECT id, recipients FROM social_report_schedules WHERE id = ?').get(parsed.reportId)) as { id: string; recipients: string } | undefined;
  if (!row) return true;
  const rest = recipientIds(row.recipients).filter((id) => id !== parsed.personId);
  if (!rest.length) await db.prepare('DELETE FROM social_report_schedules WHERE id = ?').run(row.id);
  else await db.prepare('UPDATE social_report_schedules SET recipients = ? WHERE id = ?').run(JSON.stringify(rest), row.id);
  return true;
}

// ---------- El email ----------

const INK = '#111111';
const MUTED = '#777777';
const LINE = '#e5e5e5';

const excerpt = (text: string, max = 90) => {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
};

/**
 * El email del reporte con los números de `actor` (las cuentas que ve). null
 * si no ve ninguna cuenta: no se le manda nada.
 */
export async function buildReportEmail(
  actor: SocialActor,
  opts: { frequency: ReportFrequency; timezone: string; locale: string | null; from: string | null; now?: Date; unsubscribeUrl?: string | null; data?: SocialDashboard },
): Promise<{ subject: string; text: string; html: string } | null> {
  const now = opts.now ?? new Date();
  const tz = isValidTimeZone(opts.timezone) ? opts.timezone : 'UTC';
  const period = reportPeriod(opts.frequency, now, tz);
  const d = opts.data ?? (await socialDashboard(actor, undefined, { from: period.from, to: period.to, tz }, now));
  if (!d.accountCount) return null;
  const locale = mailLocale(opts.locale);
  const t = translator(locale);
  const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const pct = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0, signDisplay: 'exceptZero' });
  const dayFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const day = (s: string) => dayFmt.format(new Date(`${s}T00:00:00Z`));
  const range = t('period', { from: day(d.range.from), to: day(d.range.to) });

  const kpis: Array<{ key: string; label: string; value: number | null; prev?: number | null }> = [
    { key: 'posts', label: t('kpi.posts'), ...d.kpis.posts },
    { key: 'impressions', label: t('kpi.impressions'), ...d.kpis.impressions },
    { key: 'reach', label: t('kpi.reach'), ...d.kpis.reach },
    { key: 'engagement', label: t('kpi.engagement'), ...d.kpis.engagement },
    { key: 'clicks', label: t('kpi.clicks'), ...d.kpis.clicks },
    { key: 'followers', label: t('kpi.followers'), ...d.kpis.followers },
  ];
  const change = (k: (typeof kpis)[number]) => {
    if (k.prev === undefined) return '';
    const dl = delta(k.value, k.prev);
    if (dl === null) return '';
    return dl === 0 ? t('same') : t('vsPrev', { change: pct.format(dl) });
  };
  const top = d.topPosts.filter((p) => p.engagement != null || p.impressions != null).slice(0, 5);
  const url = `${siteUrl()}/${locale}/app/social/analytics?from=${period.from}&to=${period.to}`;
  const why = opts.from ? t('why', { who: opts.from }) : t('whyPreview');
  const subject = t(`subject.${opts.frequency}`);
  const nothing = !d.kpis.posts.value;

  const text = [
    t(`intro.${opts.frequency}`),
    range,
    '',
    ...kpis.map((k) => `${k.label}: ${k.value == null ? '-' : num.format(k.value)}${change(k) ? ` (${change(k)})` : ''}`),
    '',
    ...(nothing
      ? [t('nothing'), '']
      : [
          t('topPosts'),
          ...top.map((p) => `  ${excerpt(p.text) || t('mediaOnly')} · ${p.account}: ${t('engagementN', { n: num.format(p.engagement ?? 0) })}`),
          '',
          t('byNetwork'),
          ...d.networks.map((x) => `  ${x.name}: ${t('postsN', { n: x.posts })}, ${t('engagementN', { n: num.format(x.engagement) })}`),
          '',
        ]),
    `${t('open')}: ${url}`,
    '',
    why,
    ...(opts.unsubscribeUrl ? [`${t('unsubscribe')}: ${opts.unsubscribeUrl}`] : []),
  ].join('\n');

  const cell = `padding:6px 0;border-bottom:1px solid ${LINE};font-size:13px;color:${INK};`;
  // La columna del cambio solo si alguno se puede comparar (sin ella los números quedan contra el borde).
  const withChange = kpis.some((k) => change(k));
  const kpiRows = kpis
    .map(
      (k) =>
        `<tr data-kpi="${k.key}"><td style="${cell}">${escapeHtml(k.label)}</td><td style="${cell}text-align:right;font-weight:600;white-space:nowrap;">${k.value == null ? '-' : escapeHtml(num.format(k.value))}</td>${withChange ? `<td style="${cell}padding-left:12px;text-align:right;color:${MUTED};white-space:nowrap;">${escapeHtml(change(k))}</td>` : ''}</tr>`,
    )
    .join('');
  const h2 = (s: string) => `<h2 style="margin:24px 0 8px;font-size:14px;font-weight:600;color:${INK};">${escapeHtml(s)}</h2>`;
  const list = (rows: Array<[string, string]>) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;">${rows
      .map(([a, b]) => `<tr><td style="${cell}">${escapeHtml(a)}</td><td style="${cell}padding-left:12px;text-align:right;white-space:nowrap;">${escapeHtml(b)}</td></tr>`)
      .join('')}</table>`;
  const body = nothing
    ? `<p style="margin:20px 0 0;font-size:13px;color:${MUTED};">${escapeHtml(t('nothing'))}</p>`
    : (top.length ? h2(t('topPosts')) + list(top.map((p) => [`${excerpt(p.text) || t('mediaOnly')} · ${p.account}`, t('engagementN', { n: num.format(p.engagement ?? 0) })])) : '') +
      (d.networks.length ? h2(t('byNetwork')) + list(d.networks.map((x) => [x.name, `${t('postsN', { n: x.posts })} · ${t('engagementN', { n: num.format(x.engagement) })}`])) : '');
  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#ffffff;">
  <div style="max-width:560px;margin:0 auto;padding:40px 24px;font-family:'SFMono-Regular', Menlo, Consolas, 'Liberation Mono', monospace;">
    <p style="margin:0 0 4px;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#888888;">zerosoft · social</p>
    <h1 style="margin:0 0 8px;font-size:20px;font-weight:600;color:#000000;">${escapeHtml(subject)}</h1>
    <p style="margin:0 0 4px;font-size:14px;line-height:1.6;color:${INK};">${escapeHtml(t(`intro.${opts.frequency}`))}</p>
    <p style="margin:0 0 16px;font-size:13px;color:${MUTED};" data-period="${period.from}/${period.to}">${escapeHtml(range)}</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;">${kpiRows}</table>
    ${body}
    <p style="margin:28px 0 0;"><a href="${escapeHtml(url)}" style="display:inline-block;padding:9px 14px;background:#111111;color:#ffffff;text-decoration:none;font-size:13px;border-radius:4px;">${escapeHtml(t('open'))}</a></p>
    <p style="margin:28px 0 0;padding-top:16px;border-top:1px solid ${LINE};font-size:11px;line-height:1.6;color:#999999;">${escapeHtml(why)}${opts.unsubscribeUrl ? ` <a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:#777777;">${escapeHtml(t('unsubscribe'))}</a>` : ''}</p>
  </div>
</body></html>`;
  return { subject, text, html };
}

interface Person {
  id: string;
  email: string | null;
  name: string | null;
  locale: string | null;
}

async function personRows(ids: string[], db: Db): Promise<Map<string, Person>> {
  if (!ids.length) return new Map();
  const rows = (await db.prepare(`SELECT id, email, name, locale FROM users WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids)) as Person[];
  return new Map(rows.map((r) => [r.id, r]));
}

/** Manda un envío a cada destinatario que hoy usa Social. Devuelve un código de error o null. */
async function deliver(r: ReportRow, now: Date, db: Db): Promise<{ error: string | null; sent: number }> {
  // Quien lo programó tiene que seguir usando Social.
  if (!(await socialActorFor(r.workspace_id, r.created_by))) return { error: 'creator_no_access', sent: 0 };
  const ids = recipientIds(r.recipients);
  const people = await personRows([...new Set([...ids, r.created_by])], db);
  const creator = people.get(r.created_by);
  const from = creator?.name || creator?.email || 'zerosoft';
  let sent = 0;
  let failed = false;
  for (const id of ids) {
    const p = people.get(id);
    if (!p?.email) continue;
    const actor = await socialActorFor(r.workspace_id, id);
    if (!actor) continue;
    const links = reportUnsubscribeLinks(r.id, id, mailLocale(p.locale), siteUrl());
    const mail = await buildReportEmail(actor, { frequency: r.frequency, timezone: r.timezone, locale: p.locale, from, now, unsubscribeUrl: links?.pageUrl }).catch(() => null);
    if (!mail) continue;
    const res = await sendEmail({ to: p.email, subject: mail.subject, text: mail.text, html: mail.html, from: appSender(), headers: reportUnsubscribeHeaders(links) }).catch(() => ({ ok: false }));
    if (res.ok) sent++;
    else failed = true;
  }
  return { error: failed && !sent ? 'send_failed' : null, sent };
}

/** Cron: entrega lo vencido. Cada fila se reclama antes de mandar. */
export async function runSocialReports(opts: { now?: Date; budgetMs?: number; limit?: number } = {}, db: Db = getDb()): Promise<{ runs: number; emails: number; failed: number }> {
  const started = Date.now();
  const nowD = opts.now ?? new Date();
  const nowIso = nowD.toISOString();
  const due = (await db
    .prepare('SELECT * FROM social_report_schedules WHERE next_run_at <= ? AND (claimed_until IS NULL OR claimed_until < ?) ORDER BY next_run_at LIMIT ?')
    .all(nowIso, nowIso, Math.min(opts.limit ?? 100, 500))) as ReportRow[];
  let runs = 0;
  let emails = 0;
  let failed = 0;
  for (const r of due) {
    if (Date.now() - started > (opts.budgetMs ?? 20_000)) break;
    const claim = await db
      .prepare('UPDATE social_report_schedules SET claimed_until = ? WHERE id = ? AND next_run_at = ? AND (claimed_until IS NULL OR claimed_until < ?)')
      .run(new Date(nowD.getTime() + 10 * 60_000).toISOString(), r.id, r.next_run_at, nowIso);
    if (!claim.changes) continue;
    let out: { error: string | null; sent: number };
    try {
      out = await deliver(r, nowD, db);
    } catch {
      out = { error: 'failed', sent: 0 };
    }
    runs++;
    emails += out.sent;
    if (out.error) failed++;
    const next = nextScheduleRun({ frequency: r.frequency, hour: Number(r.hour), weekday: Number(r.weekday), monthday: Number(r.monthday), timezone: r.timezone }, nowD).toISOString();
    await db
      .prepare('UPDATE social_report_schedules SET next_run_at = ?, claimed_until = NULL, last_sent_at = ?, last_error = ? WHERE id = ?')
      .run(next, out.error ? r.last_sent_at : nowIso, out.error, r.id);
  }
  return { runs, emails, failed };
}
