/**
 * CRM Dashboards: envío programado por email (C7), como el "Email this
 * dashboard on a recurring basis" de HubSpot. Cada día, semana o mes, a la
 * hora elegida, las personas elegidas del workspace reciben un resumen del
 * dashboard (cada tile con su número o sus primeras filas) y el link para
 * abrirlo.
 *
 * Visibilidad: cada destinatario recibe solo lo que puede ver al momento del
 * envío. Los tiles se calculan con su alcance y sus campos ocultos, nunca con
 * los de quien creó el envío; quien ya no ve el dashboard, dejó el workspace
 * o no tiene el CRM no recibe nada. Si quien lo creó ya no ve el dashboard,
 * el envío no sale para nadie.
 *
 * Cada email lleva su baja: un token firmado (HMAC con el secreto de la
 * sesión, con su propio propósito) con el envío y la persona, en el link del
 * pie (/[locale]/email/unsubscribe) y en List-Unsubscribe (RFC 8058, POST a
 * /api/crm/dashboards/schedules/unsubscribe). Darse de baja saca a esa persona
 * de ese envío; si no queda nadie, el envío se borra.
 *
 * Lo corre /api/cron/tick (cada hora) con claim por fila (compare-and-set
 * sobre next_run_at y claimed_until). Server-only.
 */
import { createTranslator } from 'next-intl';
import { getDb, type CrmDashboardRow, type Db } from './db';
import { appSender, escapeHtml, sendEmail } from './email';
import { siteUrl } from './board-urls';
import { parseScheduleUnsubscribeToken, scheduleUnsubscribeHeaders, scheduleUnsubscribeLinks } from './crm-dashboard-unsub';
import { isValidTimeZone } from './user-tz';
import { ownerScopeFor, scopeHasOwner, type Viewer } from './crm-visibility';
import { personCanUseApp } from './workspace-apps';
import { bucketLabel, bucketsSpanYears } from './crm-buckets';
import { getCrmSettings } from './crm-currency';
import { parseDashboardFilters, type TileResult, type ValueFormat } from './crm-dashboard-library';
import { DashboardError, getDashboardFor, parseConfig, tilesOf, widgetReportKey, workspacePeople, type DashboardView } from './crm-dashboards';
import {
  MAX_SCHEDULES_PER_DASHBOARD,
  type DashboardScheduleInput,
  type DashboardSendNowInput,
  type DashboardScheduleUpdate,
  type ScheduleFrequency,
  type TileData,
} from './crm-dashboards-schema';
import enMessages from '../messages/en/crm.json';
import esMessages from '../messages/es/crm.json';
import ptMessages from '../messages/pt/crm.json';

type MailLocale = 'en' | 'es' | 'pt';
const MESSAGES = { en: enMessages, es: esMessages, pt: ptMessages } as const;

function mailLocale(l: string | null | undefined): MailLocale {
  return l === 'es' || l === 'pt' ? l : 'en';
}

type T = (key: string, values?: Record<string, string | number>) => string;
function translator(locale: MailLocale): T {
  // crm.json es el contenido del namespace (sin la clave `crm` arriba): se envuelve para que `namespace: 'crm'`
  // lo encuentre. Sin esto cada título salía como la clave cruda (crm.dash.reports.<key>.name).
  return createTranslator({ locale, messages: { crm: MESSAGES[locale] } as never, namespace: 'crm' as never }) as unknown as T;
}

// ---------- Baja de un envío (sin sesión) ----------

/**
 * Saca a la persona del envío del token. Si no queda nadie, el envío se borra. true si el token sirve
 * (también si ya no estaba: repetir la baja no falla).
 */
export async function unsubscribeFromSchedule(token: unknown, db: Db = getDb()): Promise<boolean> {
  const parsed = parseScheduleUnsubscribeToken(token);
  if (!parsed) return false;
  const row = (await db.prepare('SELECT id, recipients FROM crm_dashboard_schedules WHERE id = ?').get(parsed.scheduleId)) as
    | { id: string; recipients: string }
    | undefined;
  if (!row) return true;
  const rest = recipientIds(row.recipients).filter((id) => id !== parsed.personId);
  if (!rest.length) await db.prepare('DELETE FROM crm_dashboard_schedules WHERE id = ?').run(row.id);
  else await db.prepare('UPDATE crm_dashboard_schedules SET recipients = ? WHERE id = ?').run(JSON.stringify(rest), row.id);
  return true;
}

// ---------- Cuándo sale ----------

export interface ScheduleTiming {
  frequency: ScheduleFrequency;
  hour: number;
  weekday: number;
  monthday: number;
  timezone: string;
}

/**
 * Próximo envío después de `after`, en UTC: la hora local elegida en la zona
 * elegida, el día que toca. Se prueba hora por hora (hasta 32 días), simple y
 * correcto con los cambios de horario.
 */
export function nextScheduleRun(s: ScheduleTiming, after: Date): Date {
  const tz = isValidTimeZone(s.timezone) ? s.timezone : 'UTC';
  const start = new Date(Math.floor(after.getTime() / 3_600_000) * 3_600_000 + 3_600_000);
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23', weekday: 'short', day: 'numeric' });
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  for (let i = 0; i < 24 * 32; i++) {
    const t = new Date(start.getTime() + i * 3_600_000);
    const parts = fmt.formatToParts(t);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value);
    if (hour !== s.hour) continue;
    if (s.frequency === 'daily') return t;
    if (s.frequency === 'weekly' && days.indexOf(parts.find((p) => p.type === 'weekday')?.value ?? '') === s.weekday) return t;
    if (s.frequency === 'monthly' && Number(parts.find((p) => p.type === 'day')?.value) === s.monthday) return t;
  }
  return new Date(after.getTime() + 86_400_000);
}

// ---------- Filas y DTO ----------

interface ScheduleRow {
  id: string;
  user_id: string;
  dashboard_id: string;
  created_by: string;
  frequency: ScheduleFrequency;
  hour: number;
  weekday: number;
  monthday: number;
  timezone: string;
  recipients: string;
  note: string;
  next_run_at: string;
  claimed_until: string | null;
  last_sent_at: string | null;
  last_error: string | null;
  created_at: string;
}

export interface DashboardScheduleDto {
  id: string;
  dashboardId: string;
  frequency: ScheduleFrequency;
  hour: number;
  weekday: number;
  monthday: number;
  timezone: string;
  recipients: Array<{ id: string; name: string }>;
  note: string;
  nextRunAt: string;
  lastSentAt: string | null;
  /** Por qué no salió la última vez (p. ej. quien lo creó ya no ve el dashboard), o null. */
  lastError: string | null;
  createdBy: { id: string; name: string } | null;
  canDelete: boolean;
}

function recipientIds(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export class ScheduleError extends Error {
  constructor(public readonly code: 'not_found' | 'forbidden' | 'invalid_input' | 'recipient_not_allowed' | 'too_many') {
    super(code);
  }
}

/** El dashboard visible para la persona, o not_found (sin confirmar que existe). */
async function visibleDashboard(viewer: Viewer, dashboardId: string, db: Db): Promise<DashboardView> {
  const d = await getDashboardFor(viewer, dashboardId, db);
  if (!d) throw new ScheduleError('not_found');
  return d;
}

/** ¿La persona usa el CRM y ve hoy el dashboard? (lo mismo que mira el envío antes de mandarle algo). */
async function canReceive(workspaceId: string, personId: string, dashboardId: string, db: Db): Promise<boolean> {
  const access = await personCanUseApp(workspaceId, personId, 'crm', db).catch(() => null);
  if (!access) return false;
  return !!(await getDashboardFor({ workspaceId, personId, role: access.role }, dashboardId, db));
}

/**
 * Personas del workspace que hoy pueden recibir este dashboard: usan el CRM
 * y lo ven. Es la lista del selector de destinatarios; quien solo mira se ve
 * solo a sí (lo programa para sí y no necesita la lista de los demás).
 */
export async function eligibleRecipients(viewer: Viewer, dashboardId: string, db: Db = getDb()): Promise<Array<{ id: string; name: string }>> {
  const d = await visibleDashboard(viewer, dashboardId, db);
  const people = await workspacePeople(viewer.workspaceId, db);
  const pool = d.canEdit ? people.slice(0, 500) : people.filter((p) => p.id === viewer.personId);
  const out: Array<{ id: string; name: string }> = [];
  for (const p of pool) {
    if (await canReceive(viewer.workspaceId, p.id, dashboardId, db)) out.push({ id: p.id, name: p.name || p.email });
  }
  return out;
}

async function toDto(rows: ScheduleRow[], viewer: Viewer, d: DashboardView, db: Db): Promise<DashboardScheduleDto[]> {
  const names = new Map((await workspacePeople(viewer.workspaceId, db)).map((p) => [p.id, p.name || p.email]));
  return rows.map((r) => ({
    id: r.id,
    dashboardId: r.dashboard_id,
    frequency: r.frequency,
    hour: Number(r.hour),
    weekday: Number(r.weekday),
    monthday: Number(r.monthday),
    timezone: r.timezone,
    // Quien ya no está en el workspace no aparece (y no recibe nada).
    recipients: recipientIds(r.recipients)
      .filter((id) => names.has(id))
      .map((id) => ({ id, name: names.get(id)! })),
    note: r.note,
    nextRunAt: r.next_run_at,
    lastSentAt: r.last_sent_at,
    lastError: r.last_error,
    createdBy: names.has(r.created_by) ? { id: r.created_by, name: names.get(r.created_by)! } : null,
    canDelete: r.created_by === viewer.personId || d.canManage,
  }));
}

/**
 * Envíos de un dashboard que la persona ve. Quien lo administra ve todos;
 * el resto, los que creó y los que le llegan a ella.
 */
export async function listSchedules(viewer: Viewer, dashboardId: string, db: Db = getDb()): Promise<DashboardScheduleDto[]> {
  const d = await visibleDashboard(viewer, dashboardId, db);
  const rows = (await db
    .prepare('SELECT * FROM crm_dashboard_schedules WHERE user_id = ? AND dashboard_id = ? ORDER BY created_at ASC')
    .all(viewer.workspaceId, dashboardId)) as ScheduleRow[];
  const mine = d.canManage ? rows : rows.filter((r) => r.created_by === viewer.personId || recipientIds(r.recipients).includes(viewer.personId));
  return toDto(mine, viewer, d, db);
}

/**
 * Nuevo envío. Quien edita el dashboard elige entre las personas que lo ven;
 * quien solo lo mira puede programarlo solo para sí.
 */
/**
 * Destinatarios válidos para un alta o un cambio: quien solo mira el
 * dashboard, solo a sí; si no, personas del workspace que hoy lo ven (se mira
 * cada una, no la lista entera).
 */
async function checkedRecipients(viewer: Viewer, d: DashboardView, input: { timezone: string; recipients: string[] }, db: Db): Promise<string[]> {
  if (!isValidTimeZone(input.timezone)) throw new ScheduleError('invalid_input');
  const recipients = [...new Set(input.recipients)];
  if (!d.canEdit && (recipients.length !== 1 || recipients[0] !== viewer.personId)) throw new ScheduleError('forbidden');
  const members = new Set((await workspacePeople(viewer.workspaceId, db)).map((p) => p.id));
  for (const r of recipients) {
    if (!members.has(r) || !(await canReceive(viewer.workspaceId, r, d.id, db))) throw new ScheduleError('recipient_not_allowed');
  }
  return recipients;
}

export async function createSchedule(viewer: Viewer, input: DashboardScheduleInput, db: Db = getDb(), now = new Date()): Promise<DashboardScheduleDto> {
  const d = await visibleDashboard(viewer, input.dashboardId, db);
  const n =(await db.prepare('SELECT COUNT(*) AS n FROM crm_dashboard_schedules WHERE user_id = ? AND dashboard_id = ?').get(viewer.workspaceId, d.id)) as {
    n: number;
  };
  if (Number(n.n) >= MAX_SCHEDULES_PER_DASHBOARD) throw new ScheduleError('too_many');
  const recipients = await checkedRecipients(viewer, d, input, db);
  const id = crypto.randomUUID();
  const timing: ScheduleTiming = { frequency: input.frequency, hour: input.hour, weekday: input.weekday, monthday: input.monthday, timezone: input.timezone };
  await db
    .prepare(
      `INSERT INTO crm_dashboard_schedules (id, user_id, dashboard_id, created_by, frequency, hour, weekday, monthday, timezone, recipients, note, next_run_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      viewer.workspaceId,
      d.id,
      viewer.personId,
      input.frequency,
      input.hour,
      input.weekday,
      input.monthday,
      input.timezone,
      JSON.stringify(recipients),
      input.note,
      nextScheduleRun(timing, now).toISOString(),
      now.toISOString(),
    );
  const row = (await db.prepare('SELECT * FROM crm_dashboard_schedules WHERE id = ?').get(id)) as ScheduleRow;
  return (await toDto([row], viewer, d, db))[0];
}

/** El envío y su dashboard si la persona puede cambiarlo o frenarlo: quien lo creó o quien administra el dashboard. */
async function ownSchedule(viewer: Viewer, id: string, db: Db): Promise<{ row: ScheduleRow; d: DashboardView }> {
  const row = (await db.prepare('SELECT * FROM crm_dashboard_schedules WHERE id = ? AND user_id = ?').get(id, viewer.workspaceId)) as ScheduleRow | undefined;
  if (!row) throw new ScheduleError('not_found');
  const d = await getDashboardFor(viewer, row.dashboard_id, db);
  // Uno de un dashboard que la persona no ve no existe para ella.
  if (!d) throw new ScheduleError('not_found');
  if (row.created_by !== viewer.personId && !d.canManage) throw new ScheduleError('forbidden');
  return { row, d };
}

/**
 * Cambia cuándo sale un envío, a quién y su nota (lo mismo que se elige al
 * crearlo). El próximo envío se recalcula con la hora nueva y el aviso de
 * pausa se borra: la próxima vez se vuelve a mirar si puede salir.
 */
export async function updateSchedule(viewer: Viewer, id: string, input: DashboardScheduleUpdate, db: Db = getDb(), now = new Date()): Promise<DashboardScheduleDto> {
  const { d } = await ownSchedule(viewer, id, db);
  const recipients = await checkedRecipients(viewer, d, input, db);
  const timing: ScheduleTiming = { frequency: input.frequency, hour: input.hour, weekday: input.weekday, monthday: input.monthday, timezone: input.timezone };
  await db
    .prepare(
      `UPDATE crm_dashboard_schedules SET frequency = ?, hour = ?, weekday = ?, monthday = ?, timezone = ?, recipients = ?, note = ?, next_run_at = ?, last_error = NULL
       WHERE id = ? AND user_id = ?`,
    )
    .run(
      input.frequency,
      input.hour,
      input.weekday,
      input.monthday,
      input.timezone,
      JSON.stringify(recipients),
      input.note,
      nextScheduleRun(timing, now).toISOString(),
      id,
      viewer.workspaceId,
    );
  const row = (await db.prepare('SELECT * FROM crm_dashboard_schedules WHERE id = ?').get(id)) as ScheduleRow;
  return (await toDto([row], viewer, d, db))[0];
}

/** Borra un envío: quien lo creó o quien administra el dashboard. */
export async function deleteSchedule(viewer: Viewer, id: string, db: Db = getDb()): Promise<void> {
  await ownSchedule(viewer, id, db);
  await db.prepare('DELETE FROM crm_dashboard_schedules WHERE id = ? AND user_id = ?').run(id, viewer.workspaceId);
}

// ---------- El email ----------

interface Person {
  id: string;
  email: string | null;
  name: string | null;
  locale: string | null;
  time_zone: string | null;
}

function formatters(locale: MailLocale, currency: string, t: T) {
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 });
  const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return (n: number, format: ValueFormat = 'number'): string => {
    if (format === 'money') return money.format(n);
    if (format === 'percent') return `${num.format(n)}%`;
    if (format === 'days') return t('dash.tile.days', { value: num.format(n) });
    if (format === 'moneyPerDay') return t('dash.tile.perDay', { value: money.format(n) });
    return num.format(n);
  };
}

function enumLabel(t: T, locale: MailLocale, kind: string | null, key: string, label: string | null, withYear: boolean): string {
  const has = (k: string) => {
    try {
      const v = t(k);
      return v && v !== k && !v.startsWith('crm.') ? v : null;
    } catch {
      return null;
    }
  };
  if (kind === 'bucket') return bucketLabel(key, locale, withYear);
  if (kind === 'source') return has(`enums.source.${key}`) ?? key;
  if (kind === 'lifecycle') return label ?? has(`enums.lifecycle.${key}`) ?? key;
  if (kind === 'forecastCategory') return has(`dash.forecastCat.${key}`) ?? key;
  if (kind === 'activityType') return has(`enums.activityType.${key}`) ?? key;
  if (kind === 'outcome') return has(`dash.series.${key}`) ?? key;
  return label ?? t('dash.tile.formerMember');
}

const MAX_ROWS = 6;
const INK = '#111111';
const MUTED = '#777777';
const LINE = '#e5e5e5';
const BAR = '#111111';

/** Un tile en texto y en HTML de email (tablas e inline styles, sin imágenes). */
function renderTile(title: string, data: TileData | undefined, ctx: { t: T; locale: MailLocale; fmt: ReturnType<typeof formatters> }): { text: string[]; html: string } | null {
  const { t, locale, fmt } = ctx;
  const head = `<p style="margin:24px 0 6px;font-size:13px;font-weight:600;color:${INK};">${escapeHtml(title)}</p>`;
  if (!data || data.kind === 'error') {
    return { text: [title, `  ${t('dash.tile.error')}`], html: `${head}<p style="margin:0;font-size:13px;color:${MUTED};">${escapeHtml(t('dash.tile.error'))}</p>` };
  }
  if (data.kind === 'custom') {
    const res = data.report.result;
    if (res.kind === 'aggregate') {
      const value = fmt(res.total, res.metric.field?.money ? 'money' : 'number');
      return { text: [title, `  ${value}`], html: `${head}<p style="margin:0;font-size:24px;font-weight:600;color:${INK};">${escapeHtml(value)}</p>` };
    }
    const value = t('dash.tile.records', { count: res.total });
    return { text: [title, `  ${value}`], html: `${head}<p style="margin:0;font-size:14px;color:${INK};">${escapeHtml(value)}</p>` };
  }
  const r = data as TileResult;
  if (r.kind === 'kpi') {
    const value = fmt(r.value, r.format);
    const prev = r.prev !== null ? t('dash.tile.vsPrevValue', { value: fmt(r.prev, r.format === 'moneyPerDay' ? 'money' : r.format) }) : t('dash.tile.noPrev');
    return {
      text: [title, `  ${value} (${prev})`],
      html: `${head}<p style="margin:0;font-size:26px;font-weight:600;color:${INK};">${escapeHtml(value)}</p><p style="margin:2px 0 0;font-size:12px;color:${MUTED};">${escapeHtml(prev)}</p>`,
    };
  }
  if (r.kind === 'chart') {
    const withYear = r.categoryKind === 'bucket' && bucketsSpanYears(r.categories.map((c) => c.key));
    const totals = r.categories.map((_, i) => r.series.reduce((s, x) => s + (x.values[i] ?? 0), 0));
    if (!totals.some((v) => v !== 0)) {
      return { text: [title, `  ${t('dash.tile.noData')}`], html: `${head}<p style="margin:0;font-size:13px;color:${MUTED};">${escapeHtml(t('dash.tile.noData'))}</p>` };
    }
    // Los períodos van en orden; las categorías, de mayor a menor.
    const order = r.categories.map((_, i) => i);
    if (r.categoryKind !== 'bucket') order.sort((a, b) => totals[b] - totals[a]);
    const shown = order.slice(0, MAX_ROWS);
    const max = Math.max(...shown.map((i) => Math.abs(totals[i])), 1);
    const rows = shown.map((i) => {
      const c = r.categories[i];
      return { label: enumLabel(t, locale, r.categoryKind, c.key, c.label, withYear), value: fmt(totals[i], r.format), pct: Math.round((Math.abs(totals[i]) / max) * 100) };
    });
    const more = r.categories.length - shown.length;
    const html =
      head +
      `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:13px;">` +
      rows
        .map(
          (x) =>
            `<tr><td style="padding:4px 8px 4px 0;color:${INK};width:40%;">${escapeHtml(x.label)}</td>` +
            `<td style="padding:4px 8px 4px 0;"><div style="height:8px;width:${Math.max(x.pct, 2)}%;background:${BAR};"></div></td>` +
            `<td style="padding:4px 0;text-align:right;white-space:nowrap;color:${INK};">${escapeHtml(x.value)}</td></tr>`,
        )
        .join('') +
      `</table>` +
      (r.total !== null ? `<p style="margin:6px 0 0;font-size:12px;color:${MUTED};">${escapeHtml(t('dash.tile.total'))}: ${escapeHtml(fmt(r.total, r.format))}</p>` : '') +
      (more > 0 ? `<p style="margin:2px 0 0;font-size:12px;color:${MUTED};">+${more}</p>` : '');
    return { text: [title, ...rows.map((x) => `  ${x.label}: ${x.value}`), ...(more > 0 ? [`  +${more}`] : [])], html };
  }
  // Registros (deals que cierran este mes, próximas tareas).
  if (!r.rows.length) {
    return { text: [title, `  ${t('dash.tile.noData')}`], html: `${head}<p style="margin:0;font-size:13px;color:${MUTED};">${escapeHtml(t('dash.tile.noData'))}</p>` };
  }
  const rows = r.rows.slice(0, MAX_ROWS).map((x) => ({ name: x.name || '-', value: x.amount !== null ? fmt(x.amount, 'money') : '' }));
  const more = r.total - rows.length;
  const html =
    head +
    `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:13px;">` +
    rows
      .map((x) => `<tr><td style="padding:4px 8px 4px 0;border-bottom:1px solid ${LINE};color:${INK};">${escapeHtml(x.name)}</td><td style="padding:4px 0;border-bottom:1px solid ${LINE};text-align:right;white-space:nowrap;color:${INK};">${escapeHtml(x.value)}</td></tr>`)
      .join('') +
    `</table>` +
    (more > 0 ? `<p style="margin:6px 0 0;font-size:12px;color:${MUTED};">+${more}</p>` : '');
  return { text: [title, ...rows.map((x) => `  ${x.name}${x.value ? `: ${x.value}` : ''}`), ...(more > 0 ? [`  +${more}`] : [])], html };
}

const COPY: Record<MailLocale, { subject: string; intro: string; introOnce: string; open: string; why: string; whyOnce: string; empty: string; note: string; unsubscribe: string }> = {
  en: {
    subject: 'Dashboard: {name}',
    intro: 'Your {frequency} summary of the {name} dashboard. It counts only the records you can see.',
    introOnce: 'A summary of the {name} dashboard as of today. It counts only the records you can see.',
    open: 'Open the dashboard',
    why: 'You get this email because {who} scheduled it for you in the CRM.',
    whyOnce: 'You get this email because {who} sent it to you from the CRM. It is sent once.',
    empty: 'This dashboard has no reports yet.',
    note: 'Note from {who}',
    unsubscribe: 'Stop getting this email',
  },
  es: {
    subject: 'Dashboard: {name}',
    intro: 'Tu resumen {frequency} del dashboard {name}. Cuenta solo los registros que podés ver.',
    introOnce: 'Un resumen del dashboard {name} a hoy. Cuenta solo los registros que podés ver.',
    open: 'Abrir el dashboard',
    why: 'Te llega este email porque {who} lo programó para vos en el CRM.',
    whyOnce: 'Te llega este email porque {who} te lo mandó desde el CRM. Sale una sola vez.',
    empty: 'Este dashboard todavía no tiene reportes.',
    note: 'Nota de {who}',
    unsubscribe: 'No recibir más este email',
  },
  pt: {
    subject: 'Dashboard: {name}',
    intro: 'Seu resumo {frequency} do dashboard {name}. Conta só os registros que você pode ver.',
    introOnce: 'Um resumo do dashboard {name} até hoje. Conta só os registros que você pode ver.',
    open: 'Abrir o dashboard',
    why: 'Você recebe este email porque {who} o agendou para você no CRM.',
    whyOnce: 'Você recebe este email porque {who} o enviou para você pelo CRM. É enviado uma vez só.',
    empty: 'Este dashboard ainda não tem relatórios.',
    note: 'Nota de {who}',
    unsubscribe: 'Não receber mais este email',
  },
};

const FREQ_WORD: Record<MailLocale, Record<ScheduleFrequency, string>> = {
  en: { daily: 'daily', weekly: 'weekly', monthly: 'monthly' },
  es: { daily: 'diario', weekly: 'semanal', monthly: 'mensual' },
  pt: { daily: 'diário', weekly: 'semanal', monthly: 'mensal' },
};

const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');

/**
 * El email de un dashboard para una persona, con sus números. null si hoy
 * no lo ve o no usa el CRM (no se le manda nada).
 */
export async function buildDashboardEmail(
  workspaceId: string,
  dashboardId: string,
  person: Person,
  /** `once`: el envío único de "Mandar ahora" (sin baja: no se repite). */
  opts: { frequency: ScheduleFrequency | 'once'; from: string; note?: string; now?: Date; unsubscribeUrl?: string | null },
  db: Db = getDb(),
): Promise<{ subject: string; text: string; html: string } | null> {
  const access = await personCanUseApp(workspaceId, person.id, 'crm', db).catch(() => null);
  if (!access) return null;
  const viewer: Viewer = { workspaceId, personId: person.id, role: access.role };
  const d = await getDashboardFor(viewer, dashboardId, db);
  if (!d) return null;
  const locale = mailLocale(person.locale);
  const t = translator(locale);
  const scope = await ownerScopeFor(viewer, db);
  const people = await workspacePeople(workspaceId, db);
  const tv = {
    viewer,
    scope,
    fieldViewer: viewer,
    owners: people.filter((p) => scopeHasOwner(scope, p.id)),
    locale,
    now: opts.now,
  };
  const tiles = await tilesOf(tv, d, parseDashboardFilters(d.filters), undefined, db);
  const currency = (await getCrmSettings(workspaceId, db).catch(() => null))?.baseCurrency ?? 'USD';
  const fmt = formatters(locale, currency, t);
  const L = COPY[locale];
  const titleOf = (w: DashboardView['widgets'][number]) => {
    const cfg = parseConfig(w.config);
    if (cfg.title) return cfg.title;
    const data = tiles[w.id];
    if (data?.kind === 'custom') return data.report.name;
    const key = widgetReportKey(w);
    return key ? t(`dash.reports.${key}.name`) : t('dashboards.widgets.custom_report');
  };
  const parts = d.widgets.slice(0, 30).map((w) => renderTile(titleOf(w), tiles[w.id], { t, locale, fmt })).filter((x): x is NonNullable<typeof x> => !!x);
  const url = `${siteUrl()}/${locale}/app/crm/dashboards?d=${encodeURIComponent(d.id)}`;
  const intro = opts.frequency === 'once' ? fill(L.introOnce, { name: d.name }) : fill(L.intro, { frequency: FREQ_WORD[locale][opts.frequency], name: d.name });
  const why = fill(opts.frequency === 'once' ? L.whyOnce : L.why, { who: opts.from });
  const note = opts.note?.trim() ? opts.note.trim() : '';
  const text = [
    intro,
    ...(note ? ['', `${fill(L.note, { who: opts.from })}:`, note] : []),
    '',
    ...(parts.length ? parts.flatMap((p) => [...p.text, '']) : [L.empty, '']),
    `${L.open}: ${url}`,
    '',
    why,
    ...(opts.unsubscribeUrl ? [`${L.unsubscribe}: ${opts.unsubscribeUrl}`] : []),
  ].join('\n');
  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#ffffff;">
  <div style="max-width:560px;margin:0 auto;padding:40px 24px;font-family:'SFMono-Regular', Menlo, Consolas, 'Liberation Mono', monospace;">
    <p style="margin:0 0 4px;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#888888;">zerosoft · crm</p>
    <h1 style="margin:0 0 12px;font-size:20px;font-weight:600;color:#000000;">${escapeHtml(d.name)}</h1>
    <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:${INK};">${escapeHtml(intro)}</p>
    ${note ? `<p style="margin:12px 0 0;padding:10px 12px;border-left:2px solid ${LINE};font-size:13px;line-height:1.6;color:${INK};"><span style="color:${MUTED};">${escapeHtml(fill(L.note, { who: opts.from }))}</span><br>${escapeHtml(note)}</p>` : ''}
    ${parts.length ? parts.map((p) => p.html).join('') : `<p style="margin:16px 0 0;font-size:13px;color:${MUTED};">${escapeHtml(L.empty)}</p>`}
    <p style="margin:28px 0 0;"><a href="${escapeHtml(url)}" style="display:inline-block;padding:9px 14px;background:#111111;color:#ffffff;text-decoration:none;font-size:13px;border-radius:4px;">${escapeHtml(L.open)}</a></p>
    <p style="margin:28px 0 0;padding-top:16px;border-top:1px solid ${LINE};font-size:11px;line-height:1.6;color:#999999;">${escapeHtml(why)}${opts.unsubscribeUrl ? ` <a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:#777777;">${escapeHtml(L.unsubscribe)}</a>` : ''}</p>
  </div>
</body></html>`;
  return { subject: fill(L.subject, { name: d.name }), text, html };
}

async function personRows(ids: string[], db: Db): Promise<Map<string, Person>> {
  if (!ids.length) return new Map();
  const rows = (await db
    .prepare(`SELECT id, email, name, locale, time_zone FROM users WHERE id IN (${ids.map(() => '?').join(',')})`)
    .all(...ids)) as Person[];
  return new Map(rows.map((r) => [r.id, r]));
}

/** Manda un envío a cada destinatario que hoy ve el dashboard. Devuelve un código de error o null. */
async function deliver(r: ScheduleRow, now: Date, db: Db): Promise<{ error: string | null; sent: number }> {
  const dashboard = (await db.prepare('SELECT * FROM crm_dashboards WHERE id = ? AND user_id = ?').get(r.dashboard_id, r.user_id)) as CrmDashboardRow | undefined;
  if (!dashboard) return { error: 'dashboard_missing', sent: 0 };
  // Quien lo creó tiene que seguir usando el CRM y viendo el dashboard.
  const creatorAccess = await personCanUseApp(r.user_id, r.created_by, 'crm', db).catch(() => null);
  if (!creatorAccess) return { error: 'creator_no_access', sent: 0 };
  if (!(await getDashboardFor({ workspaceId: r.user_id, personId: r.created_by, role: creatorAccess.role }, r.dashboard_id, db))) {
    return { error: 'creator_no_access', sent: 0 };
  }
  const ids = recipientIds(r.recipients);
  const members = new Set((await workspacePeople(r.user_id, db)).map((p) => p.id));
  const people = await personRows([...new Set([...ids, r.created_by])], db);
  const creator = people.get(r.created_by);
  const from = creator?.name || creator?.email || 'zerosoft';
  let sent = 0;
  for (const id of ids) {
    const p = people.get(id);
    if (!p?.email || !members.has(id)) continue;
    const links = scheduleUnsubscribeLinks(r.id, id, mailLocale(p.locale), siteUrl());
    const mail = await buildDashboardEmail(r.user_id, r.dashboard_id, p, { frequency: r.frequency, from, note: r.note, now, unsubscribeUrl: links?.pageUrl }, db).catch(() => null);
    if (!mail) continue;
    const res = await sendEmail({
      to: p.email,
      from: appSender(),
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      headers: scheduleUnsubscribeHeaders(links),
      idempotencyKey: `crmdash-${r.id}-${r.next_run_at}-${id}`,
    }).catch(() => ({ ok: false, error: 'email_failed' }));
    if (res.ok) sent++;
  }
  return { error: null, sent };
}

/**
 * "Mandar ahora": el dashboard sale una sola vez, en el momento, a las personas
 * elegidas (las mismas reglas que un envío programado: personas del workspace
 * que hoy lo ven; quien solo mira se lo manda a sí). Cada una recibe los
 * números que puede ver. No queda programado ni lleva link de baja.
 */
export async function sendDashboardNow(
  viewer: Viewer,
  input: DashboardSendNowInput,
  db: Db = getDb(),
  now = new Date(),
): Promise<{ sent: number; recipients: number }> {
  const d = await visibleDashboard(viewer, input.dashboardId, db);
  const recipients = await checkedRecipients(viewer, d, { timezone: 'UTC', recipients: input.recipients }, db);
  const people = await personRows([...new Set([...recipients, viewer.personId])], db);
  const me = people.get(viewer.personId);
  const from = me?.name || me?.email || 'zerosoft';
  const sendId = crypto.randomUUID();
  let sent = 0;
  for (const id of recipients) {
    const p = people.get(id);
    if (!p?.email) continue;
    const mail = await buildDashboardEmail(viewer.workspaceId, d.id, p, { frequency: 'once', from, note: input.note, now }, db).catch(() => null);
    if (!mail) continue;
    const res = await sendEmail({
      to: p.email,
      from: appSender(),
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      idempotencyKey: `crmdash-once-${sendId}-${id}`,
    }).catch(() => ({ ok: false, error: 'email_failed' }));
    if (res.ok) sent++;
  }
  return { sent, recipients: recipients.length };
}

/** Cron: los envíos vencidos (claim por fila para no mandar dos veces). */
export async function runDashboardSchedules(opts: { now?: Date; budgetMs?: number; limit?: number } = {}, db: Db = getDb()): Promise<{ runs: number; emails: number; failed: number }> {
  const started = Date.now();
  const nowD = opts.now ?? new Date();
  const nowIso = nowD.toISOString();
  const due = (await db
    .prepare(
      'SELECT * FROM crm_dashboard_schedules WHERE next_run_at <= ? AND (claimed_until IS NULL OR claimed_until < ?) ORDER BY next_run_at LIMIT ?',
    )
    .all(nowIso, nowIso, Math.min(opts.limit ?? 100, 500))) as ScheduleRow[];
  let runs = 0;
  let emails = 0;
  let failed = 0;
  for (const r of due) {
    if (Date.now() - started > (opts.budgetMs ?? 20_000)) break;
    const claim = await db
      .prepare('UPDATE crm_dashboard_schedules SET claimed_until = ? WHERE id = ? AND next_run_at = ? AND (claimed_until IS NULL OR claimed_until < ?)')
      .run(new Date(nowD.getTime() + 10 * 60_000).toISOString(), r.id, r.next_run_at, nowIso);
    if (!claim.changes) continue;
    let out: { error: string | null; sent: number };
    try {
      out = await deliver(r, nowD, db);
    } catch (err) {
      out = { error: err instanceof DashboardError ? err.code : 'failed', sent: 0 };
    }
    runs++;
    emails += out.sent;
    if (out.error) failed++;
    const next = nextScheduleRun(
      { frequency: r.frequency, hour: Number(r.hour), weekday: Number(r.weekday), monthday: Number(r.monthday), timezone: r.timezone },
      nowD,
    ).toISOString();
    await db
      .prepare('UPDATE crm_dashboard_schedules SET next_run_at = ?, claimed_until = NULL, last_sent_at = ?, last_error = ? WHERE id = ?')
      .run(next, out.error ? r.last_sent_at : nowIso, out.error, r.id);
  }
  return { runs, emails, failed };
}
