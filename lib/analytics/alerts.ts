/**
 * Alertas sobre insights de tendencias y de embudos. En un embudo se mira la
 * conversión total (del primer al último paso, en %) sobre el rango de fechas
 * del insight. El cron de cada hora reclama las que
 * vencieron (compare-and-set), mira el último intervalo cerrado y avisa solo
 * al pasar de "bien" a "disparada", así una alerta sostenida no repite el
 * aviso. Se avisa por notificación dentro de la app y, si la alerta lo pide,
 * por email, a quienes siguen teniendo acceso a Pulse en el workspace, y
 * además a un webhook propio de la alerta (Slack, Discord o JSON).
 * Server-only.
 */
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { getDb } from '../db';
import { appSender, escapeHtml, sendEmail } from '../email';
import { createNotification } from '../notifications';
import { localized, recipientLocale, renderLocalized } from '../notification-copy';
import { rateLimit } from '../rate-limit';
import { open, seal } from '../secret-box';
import { listOwnerSpacePeople } from '../workspace';
import { alertWebhookHint, alertWebhookKind, cleanAlertWebhookUrl, postAlertWebhook, type AlertWebhookPayload } from './alert-webhook';
import { getInsight } from './records';
import { runFunnel, runTrends } from './query';
import type { ProjectRow } from './projects';
import type { AlertCheckDto, AlertCheckOutcome, AlertDto, AlertInput, FunnelQuery, InsightQuery, TrendsQuery } from './types';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const CLAIM_MS = 10 * 60_000;
export const ALERTS_PER_PROJECT = 50;
/** Emails de alertas por workspace y por hora: un umbral mal puesto no llena casillas. */
export const ALERT_EMAILS_PER_HOUR = 60;
/** Entregas a webhooks (disparos y pruebas) por workspace y por hora. */
export const ALERT_WEBHOOKS_PER_HOUR = 120;
/** Chequeos que se guardan por alerta en el historial. */
export const ALERT_CHECKS_KEPT = 50;

interface AlertRow {
  id: string;
  project_id: string;
  insight_id: string;
  insight_name?: string;
  insight_kind?: string;
  name: string;
  series_index: number;
  condition: string;
  threshold: number;
  frequency: string;
  enabled: number;
  subscribers: string;
  email?: number | null;
  webhook_url?: string | null;
  webhook_error?: string | null;
  webhook_sent_at?: number | null;
  state: string;
  last_value: number | null;
  last_checked_at: number | null;
  last_fired_at: number | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

function toDto(r: AlertRow): AlertDto {
  let subs: string[] = [];
  try {
    subs = z.array(z.string()).parse(JSON.parse(r.subscribers));
  } catch {
    subs = [];
  }
  const url = r.webhook_url ? open(r.webhook_url) : '';
  return {
    id: r.id,
    name: r.name,
    insightId: r.insight_id,
    insightName: r.insight_name ?? '',
    insightKind: r.insight_kind === 'funnel' ? 'funnel' : 'trends',
    seriesIndex: Number(r.series_index),
    condition: r.condition as AlertDto['condition'],
    threshold: Number(r.threshold),
    frequency: r.frequency as AlertDto['frequency'],
    enabled: Number(r.enabled) === 1,
    subscribers: subs,
    email: Number(r.email ?? 0) === 1,
    webhook: url ? { kind: alertWebhookKind(url), hint: alertWebhookHint(url) } : null,
    webhookError: url && r.webhook_error ? r.webhook_error : null,
    webhookSentAt: url && r.webhook_sent_at != null ? Number(r.webhook_sent_at) : null,
    state: r.state as AlertDto['state'],
    lastValue: r.last_value === null ? null : Number(r.last_value),
    lastCheckedAt: r.last_checked_at === null ? null : Number(r.last_checked_at),
    lastFiredAt: r.last_fired_at === null ? null : Number(r.last_fired_at),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const SELECT = `SELECT a.*, i.name AS insight_name, i.kind AS insight_kind FROM analytics_alerts a JOIN analytics_insights i ON i.id = a.insight_id`;

export async function listAlerts(projectId: string, insightId?: string): Promise<AlertDto[]> {
  const rows = insightId
    ? await getDb().prepare(`${SELECT} WHERE a.project_id = ? AND a.insight_id = ? ORDER BY a.updated_at DESC LIMIT 100`).all(projectId, insightId)
    : await getDb().prepare(`${SELECT} WHERE a.project_id = ? ORDER BY a.updated_at DESC LIMIT 200`).all(projectId);
  return (rows as unknown as AlertRow[]).map(toDto);
}

export async function getAlert(projectId: string, id: string): Promise<AlertDto | null> {
  const r = (await getDb().prepare(`${SELECT} WHERE a.id = ? AND a.project_id = ?`).get(id, projectId)) as AlertRow | undefined;
  return r ? toDto(r) : null;
}

export type WebhookUrlError = 'invalid_webhook_url' | 'private_webhook_url';

/** updateAlert con una URL de webhook que no sirve. */
export class AlertWebhookUrlError extends Error {
  constructor(public code: WebhookUrlError) {
    super(code);
    this.name = 'AlertWebhookUrlError';
  }
}

/** undefined: no tocar. null: quitar. string: la URL cifrada. */
async function sealedWebhook(raw: string | null | undefined): Promise<{ value: string | null | undefined } | { error: WebhookUrlError }> {
  if (raw === undefined) return { value: undefined };
  if (raw === null || !raw.trim()) return { value: null };
  const clean = await cleanAlertWebhookUrl(raw);
  if ('error' in clean) return clean;
  return { value: seal(clean.url) };
}

export async function createAlert(
  projectId: string,
  personId: string,
  input: Omit<AlertInput, 'email'> & { email?: boolean },
): Promise<AlertDto | 'too_many' | 'insight_not_found' | WebhookUrlError> {
  const insight = await getInsight(projectId, input.insightId);
  if (!insight || !alertableKind(insight.query.kind)) return 'insight_not_found';
  const seriesIndex = insight.query.kind === 'funnel' ? 0 : input.seriesIndex;
  const webhook = await sealedWebhook(input.webhookUrl);
  if ('error' in webhook) return webhook.error;
  const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM analytics_alerts WHERE project_id = ?').get(projectId)) as { n: number };
  if (Number(n.n) >= ALERTS_PER_PROJECT) return 'too_many';
  const id = `al_${nanoid(12)}`;
  const ts = new Date().toISOString();
  const subs = input.subscribers.length ? input.subscribers : [personId];
  await getDb()
    .prepare(
      `INSERT INTO analytics_alerts (id, project_id, insight_id, name, series_index, condition, threshold, frequency, enabled, subscribers, email, webhook_url, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, projectId, input.insightId, input.name, seriesIndex, input.condition, input.threshold, input.frequency, input.enabled ? 1 : 0, JSON.stringify(subs), input.email ? 1 : 0, webhook.value ?? null, personId, ts, ts);
  return (await getAlert(projectId, id))!;
}

/** Tira AlertWebhookUrlError si `webhookUrl` no sirve; no cambia nada en ese caso. */
export async function updateAlert(projectId: string, id: string, patch: Partial<AlertInput>): Promise<AlertDto | null> {
  const cur = await getAlert(projectId, id);
  if (!cur) return null;
  const webhook = await sealedWebhook(patch.webhookUrl);
  if ('error' in webhook) throw new AlertWebhookUrlError(webhook.error);
  const { webhookUrl: _ignored, ...rest } = patch;
  void _ignored;
  const next = { ...cur, ...rest };
  // Cambiar la condición vuelve a evaluar y olvida el estado anterior.
  const reset = patch.condition !== undefined || patch.threshold !== undefined || patch.seriesIndex !== undefined || patch.frequency !== undefined;
  await getDb()
    .prepare(
      `UPDATE analytics_alerts SET name = ?, series_index = ?, condition = ?, threshold = ?, frequency = ?, enabled = ?, subscribers = ?, email = ?, updated_at = ?${reset ? ", state = 'ok', next_check_at = 0" : ''}${
        webhook.value !== undefined ? ', webhook_url = ?, webhook_error = NULL, webhook_sent_at = NULL' : ''
      }
       WHERE id = ? AND project_id = ?`,
    )
    .run(
      next.name,
      next.seriesIndex,
      next.condition,
      next.threshold,
      next.frequency,
      next.enabled ? 1 : 0,
      JSON.stringify(next.subscribers),
      next.email ? 1 : 0,
      new Date().toISOString(),
      ...(webhook.value !== undefined ? [webhook.value] : []),
      id,
      projectId,
    );
  return getAlert(projectId, id);
}

export async function deleteAlert(projectId: string, id: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM analytics_alerts WHERE id = ? AND project_id = ?').run(id, projectId);
  return res.changes > 0;
}

/** ¿El valor dispara la alerta? Los porcentajes comparan con el intervalo anterior; sin base no disparan. */
export function alertFires(condition: AlertDto['condition'], threshold: number, value: number, previous: number | null): boolean {
  switch (condition) {
    case 'above':
      return value > threshold;
    case 'below':
      return value < threshold;
    case 'increase_pct':
      return previous !== null && previous > 0 && ((value - previous) / previous) * 100 > threshold;
    case 'decrease_pct':
      return previous !== null && previous > 0 && ((previous - value) / previous) * 100 > threshold;
  }
}

/** Tipos de insight que aceptan alertas. */
export function alertableKind(kind: InsightQuery['kind']): kind is 'trends' | 'funnel' {
  return kind === 'trends' || kind === 'funnel';
}

/** Conversión total de un embudo en %, con dos decimales; null si nadie entró al primer paso. */
export function funnelConversionPct(counts: number[]): number | null {
  const first = counts[0] ?? 0;
  if (!first || counts.length < 2) return null;
  return Math.round(((counts[counts.length - 1] ?? 0) / first) * 10_000) / 100;
}

/**
 * Conversión de un embudo sobre su propio rango de fechas, ahora y un
 * intervalo antes (el mismo rango corrido una hora o un día). Sin apertura:
 * la alerta mira el embudo entero.
 */
export async function funnelAlertValues(project: ProjectRow, query: FunnelQuery, frequency: 'hourly' | 'daily', now: number): Promise<{ value: number; previous: number | null } | null> {
  const q: FunnelQuery = { ...query, breakdown: null, display: 'steps' };
  const res = await runFunnel(project, q, now);
  const value = funnelConversionPct(res.steps.map((s) => s.count));
  if (value === null) return null;
  const before = await runFunnel(project, q, now - (frequency === 'hourly' ? HOUR : DAY));
  return { value, previous: funnelConversionPct(before.steps.map((s) => s.count)) };
}

/** Cómo se lee el valor en los avisos: la conversión de un embudo va con %. */
export function alertValueText(kind: 'trends' | 'funnel', value: number | null): string {
  return kind === 'funnel' && value !== null ? `${value}%` : String(value);
}

/** Valor del último intervalo cerrado y el anterior. El intervalo en curso no cuenta: va por la mitad y dispararía solo. */
export async function alertValues(project: ProjectRow, query: TrendsQuery, seriesIndex: number, frequency: 'hourly' | 'daily', now: number): Promise<{ value: number; previous: number | null } | null> {
  const interval = frequency === 'hourly' ? 'hour' : 'day';
  const q: TrendsQuery = { ...query, interval, compare: false, breakdown: null, breakdownsMore: [], breakdownCohorts: null, dateRange: { from: frequency === 'hourly' ? '-4h' : '-4d' } };
  const res = await runTrends(project, q, now);
  const s = res.series[seriesIndex] ?? res.series[0];
  if (!s || s.data.length < 2) return null;
  const closed = s.data.slice(0, -1);
  return { value: closed[closed.length - 1], previous: closed.length >= 2 ? closed[closed.length - 2] : null };
}

/** Lo que pasó en un chequeo, para el historial. */
type CheckResult = Omit<AlertCheckDto, 'id' | 'checkedAt'>;

const NO_DATA: CheckResult = { outcome: 'no_data', value: null, previous: null, notified: 0, emailed: 0, webhook: null };

/** Guarda un chequeo y deja solo los últimos ALERT_CHECKS_KEPT de la alerta. */
async function recordCheck(alertId: string, checkedAt: number, r: CheckResult): Promise<void> {
  const db = getDb();
  await db
    .prepare('INSERT INTO analytics_alert_checks (id, alert_id, checked_at, outcome, value, previous, notified, emailed, webhook) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(`ac_${nanoid(12)}`, alertId, checkedAt, r.outcome, r.value, r.previous, r.notified, r.emailed, r.webhook);
  await db
    .prepare(
      `DELETE FROM analytics_alert_checks WHERE alert_id = ? AND id NOT IN (
         SELECT id FROM analytics_alert_checks WHERE alert_id = ? ORDER BY checked_at DESC, id DESC LIMIT ?)`,
    )
    .run(alertId, alertId, ALERT_CHECKS_KEPT);
}

/** Historial de una alerta del proyecto, el más nuevo primero. */
export async function listAlertChecks(projectId: string, alertId: string): Promise<AlertCheckDto[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT c.* FROM analytics_alert_checks c JOIN analytics_alerts a ON a.id = c.alert_id
       WHERE c.alert_id = ? AND a.project_id = ? ORDER BY c.checked_at DESC, c.id DESC LIMIT ?`,
    )
    .all(alertId, projectId, ALERT_CHECKS_KEPT)) as unknown as Array<{
    id: string;
    checked_at: number;
    outcome: string;
    value: number | null;
    previous: number | null;
    notified: number;
    emailed: number;
    webhook: string | null;
  }>;
  return rows.map((r) => ({
    id: r.id,
    checkedAt: Number(r.checked_at),
    outcome: r.outcome as AlertCheckOutcome,
    value: r.value === null ? null : Number(r.value),
    previous: r.previous === null ? null : Number(r.previous),
    notified: Number(r.notified),
    emailed: Number(r.emailed),
    webhook: r.webhook || null,
  }));
}

export interface AlertsCronResult {
  checked: number;
  fired: number;
}

/**
 * Corre las alertas vencidas. Tope de tiempo propio y de alertas por proyecto
 * en cada corrida, así un proyecto con muchas no deja sin turno a los demás ni
 * se come el presupuesto del resto del cron.
 */
export async function runAlertsCron(opts: { budgetMs?: number; now?: number } = {}): Promise<AlertsCronResult> {
  const started = Date.now();
  const now = opts.now ?? Date.now();
  const budget = opts.budgetMs ?? 8000;
  const db = getDb();
  const out: AlertsCronResult = { checked: 0, fired: 0 };
  const due = (await db
    .prepare(
      `SELECT a.*, p.workspace_id AS workspace_id FROM analytics_alerts a JOIN analytics_projects p ON p.id = a.project_id
       WHERE a.enabled = 1 AND a.next_check_at <= ? AND (a.claimed_at IS NULL OR a.claimed_at < ?) AND p.deleted_at IS NULL
       ORDER BY a.next_check_at LIMIT 200`,
    )
    .all(now, now - CLAIM_MS)) as unknown as Array<AlertRow & { workspace_id: string }>;
  const perProject = new Map<string, number>();
  for (const a of due) {
    if (Date.now() - started > budget) break;
    const n = perProject.get(a.project_id) ?? 0;
    if (n >= 10) continue;
    perProject.set(a.project_id, n + 1);
    const claim = await db.prepare('UPDATE analytics_alerts SET claimed_at = ? WHERE id = ? AND enabled = 1 AND (claimed_at IS NULL OR claimed_at < ?)').run(now, a.id, now - CLAIM_MS);
    if (claim.changes !== 1) continue;
    const every = a.frequency === 'hourly' ? HOUR : DAY;
    let result: CheckResult;
    try {
      result = await checkAlert(a, now);
      out.checked++;
      if (result.outcome === 'fired') out.fired++;
    } catch (err) {
      console.error('[analytics alerts]', a.id, err instanceof Error ? err.message : 'error');
      await db.prepare("UPDATE analytics_alerts SET state = 'error', last_checked_at = ? WHERE id = ?").run(now, a.id);
      result = { ...NO_DATA, outcome: 'error' };
    }
    try {
      // El historial no frena el cron: si no se puede guardar, la alerta igual se controló.
      await recordCheck(a.id, now, result);
    } catch (err) {
      console.error('[analytics alerts] history', a.id, err instanceof Error ? err.message : 'error');
    } finally {
      await db.prepare('UPDATE analytics_alerts SET claimed_at = NULL, next_check_at = ? WHERE id = ?').run(now + every, a.id);
    }
  }
  return out;
}

async function checkAlert(a: AlertRow & { workspace_id: string }, now: number): Promise<CheckResult> {
  const db = getDb();
  const project = (await db.prepare('SELECT * FROM analytics_projects WHERE id = ? AND deleted_at IS NULL').get(a.project_id)) as ProjectRow | undefined;
  if (!project) return NO_DATA;
  const insight = await getInsight(project.id, a.insight_id);
  if (!insight) return NO_DATA;
  const freq = a.frequency === 'hourly' ? 'hourly' : 'daily';
  const v =
    insight.query.kind === 'trends'
      ? await alertValues(project, insight.query, Number(a.series_index), freq, now)
      : insight.query.kind === 'funnel'
        ? await funnelAlertValues(project, insight.query, freq, now)
        : null;
  if (!v) return NO_DATA;
  const firing = alertFires(a.condition as AlertDto['condition'], Number(a.threshold), v.value, v.previous);
  const wasFiring = a.state === 'firing';
  await db
    .prepare(`UPDATE analytics_alerts SET state = ?, last_value = ?, last_checked_at = ?${firing && !wasFiring ? ', last_fired_at = ?' : ''} WHERE id = ?`)
    .run(...(firing && !wasFiring ? [firing ? 'firing' : 'ok', v.value, now, now, a.id] : [firing ? 'firing' : 'ok', v.value, now, a.id]));
  const result: CheckResult = { outcome: firing ? (wasFiring ? 'firing' : 'fired') : 'ok', value: v.value, previous: v.previous, notified: 0, emailed: 0, webhook: null };
  if (!firing || wasFiring) return result;
  // Solo quienes hoy tienen la app en este workspace (alguien pudo perder el acceso desde que se suscribió).
  let subs: string[] = [];
  try {
    subs = z.array(z.string()).parse(JSON.parse(a.subscribers));
  } catch {
    subs = [];
  }
  const people = new Map((await listOwnerSpacePeople(a.workspace_id, { app: 'pulse' })).map((p) => [p.id, p]));
  const title = localized('analyticsAlertTitle', { name: a.name });
  const kind = insight.query.kind === 'funnel' ? 'funnel' : 'trends';
  const body = localized('analyticsAlertBody', { value: alertValueText(kind, v.value), insight: insight.name });
  for (const userId of subs) {
    const person = people.get(userId);
    if (!person) continue;
    await createNotification({
      userId,
      type: 'analytics_alert',
      title,
      body,
      href: `/app/pulse/insights/${insight.id}`,
      sourceType: 'analytics_alert',
      sourceId: a.id,
    });
    result.notified++;
    if (Number(a.email ?? 0) === 1 && person.email) {
      // Un email que falla no frena el aviso a los demás ni deja la alerta en error.
      const sent = await emailAlert(a.workspace_id, person.id, person.email, { title, body, insightId: insight.id }).catch((err) => {
        console.error('[analytics alerts] email', a.id, err instanceof Error ? err.message : 'error');
        return false;
      });
      if (sent) result.emailed++;
    }
  }
  // El webhook va una vez por disparo, no por persona. Si falla, la alerta sigue disparada y el error queda a la vista.
  const hook = await deliverWebhook(a, 'pulse.alert.fired', { id: insight.id, name: insight.name, kind }, v.value, v.previous, now);
  if (hook) result.webhook = hook.ok ? 'ok' : hook.error;
  return result;
}

const WEBHOOK_TEXT: Record<'en' | 'es' | 'pt', { test: string }> = {
  en: { test: 'Test from Pulse: this alert will post here when it fires.' },
  es: { test: 'Prueba de Pulse: esta alerta va a avisar acá cuando se dispare.' },
  pt: { test: 'Teste do Pulse: este alerta vai avisar aqui quando disparar.' },
};

/** Envía al webhook de la alerta y guarda el resultado. Devuelve null si la alerta no tiene webhook. */
async function deliverWebhook(
  a: AlertRow & { workspace_id: string },
  event: AlertWebhookPayload['event'],
  insight: { id: string; name: string; kind: 'trends' | 'funnel' },
  value: number | null,
  previous: number | null,
  now: number,
): Promise<{ ok: true } | { ok: false; error: string } | null> {
  const url = a.webhook_url ? open(a.webhook_url) : '';
  if (!url) return null;
  const db = getDb();
  if (process.env.RATE_LIMIT_DISABLED !== 'true' && !(await rateLimit(`aalert-hook:${a.workspace_id}`, ALERT_WEBHOOKS_PER_HOUR, 3600)).ok) {
    await db.prepare('UPDATE analytics_alerts SET webhook_error = ? WHERE id = ?').run('rate_limited', a.id);
    return { ok: false, error: 'rate_limited' };
  }
  const locale = a.created_by ? await recipientLocale(a.created_by) : 'en';
  const text =
    event === 'pulse.alert.test'
      ? WEBHOOK_TEXT[locale].test
      : `${renderLocalized(localized('analyticsAlertTitle', { name: a.name }), locale)}. ${renderLocalized(localized('analyticsAlertBody', { value: alertValueText(insight.kind, value), insight: insight.name }), locale)}`;
  const res = await postAlertWebhook(url, {
    event,
    text,
    alert: { id: a.id, name: a.name, condition: a.condition, threshold: Number(a.threshold), frequency: a.frequency },
    insight: { id: insight.id, name: insight.name, kind: insight.kind, url: `${appUrl()}/${locale}/app/pulse/insights/${encodeURIComponent(insight.id)}` },
    value,
    previous,
    sentAt: new Date(now).toISOString(),
  });
  if (res.ok) await db.prepare("UPDATE analytics_alerts SET webhook_error = '', webhook_sent_at = ? WHERE id = ?").run(now, a.id);
  else {
    console.error('[analytics alerts] webhook', a.id, res.error);
    await db.prepare('UPDATE analytics_alerts SET webhook_error = ? WHERE id = ?').run(res.error, a.id);
  }
  return res;
}

/** Manda un mensaje de prueba al webhook de la alerta, con el último valor si lo hay. */
export async function sendAlertWebhookTest(projectId: string, id: string, now = Date.now()): Promise<{ ok: true } | { ok: false; error: string } | 'not_found' | 'no_webhook'> {
  const a = (await getDb()
    .prepare(
      `SELECT a.*, i.name AS insight_name, i.kind AS insight_kind, p.workspace_id AS workspace_id FROM analytics_alerts a
       JOIN analytics_insights i ON i.id = a.insight_id JOIN analytics_projects p ON p.id = a.project_id
       WHERE a.id = ? AND a.project_id = ?`,
    )
    .get(id, projectId)) as (AlertRow & { workspace_id: string }) | undefined;
  if (!a) return 'not_found';
  const res = await deliverWebhook(a, 'pulse.alert.test', { id: a.insight_id, name: a.insight_name ?? '', kind: a.insight_kind === 'funnel' ? 'funnel' : 'trends' }, a.last_value === null ? null : Number(a.last_value), null, now);
  return res ?? 'no_webhook';
}

const EMAIL_COPY: Record<'en' | 'es' | 'pt', { open: string; why: string }> = {
  en: { open: 'Open the insight', why: 'You get this email because you are subscribed to this alert in Pulse. You can turn email off from the insight.' },
  es: { open: 'Abrir el insight', why: 'Te llega este email porque estás suscripto a esta alerta en Pulse. Podés apagar el email desde el insight.' },
  pt: { open: 'Abrir o insight', why: 'Você recebe este email porque está inscrito neste alerta no Pulse. Você pode desligar o email no insight.' },
};

const appUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000').replace(/\/$/, '');

/** El email de una alerta disparada, en el idioma de quien lo recibe. Respeta un tope por workspace. */
async function emailAlert(
  workspaceId: string,
  userId: string,
  to: string,
  msg: { title: ReturnType<typeof localized>; body: ReturnType<typeof localized>; insightId: string },
): Promise<boolean> {
  if (process.env.RATE_LIMIT_DISABLED !== 'true' && !(await rateLimit(`aalert-mail:${workspaceId}`, ALERT_EMAILS_PER_HOUR, 3600)).ok) return false;
  const locale = await recipientLocale(userId);
  const c = EMAIL_COPY[locale];
  const subject = renderLocalized(msg.title, locale);
  const line = renderLocalized(msg.body, locale);
  const href = `${appUrl()}/${locale}/app/pulse/insights/${encodeURIComponent(msg.insightId)}`;
  const res = await sendEmail({
    to,
    subject,
    from: appSender(),
    text: [line, '', `${c.open}: ${href}`, '', c.why].join('\n'),
    html: `<p>${escapeHtml(line)}</p><p><a href="${escapeHtml(href)}">${escapeHtml(c.open)}</a></p><p style="font-size:12px;color:#666">${escapeHtml(c.why)}</p>`,
  });
  return res.ok;
}
