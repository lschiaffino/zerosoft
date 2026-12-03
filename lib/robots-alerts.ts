/**
 * Robots — avisos de fallas y pausa automática. Server-only.
 *
 * Cada corrida que termina pasa por recordRobotOutcome:
 *  - éxito (de cualquier origen): vuelve a cero el contador de fallas seguidas.
 *  - falla de una corrida automática (schedule o Flow; las manuales no
 *    cuentan, quien corre a mano ya ve el error): suma una falla. Si el robot
 *    tiene schedule y llega a pause_after fallas seguidas, se apagan las
 *    corridas automáticas (enabled = 0, paused_at) y se avisa siempre por
 *    email. Si no, con failure_alerts prendido se manda un email, como mucho
 *    uno por robot cada ROBOTS_ALERT_THROTTLE_HOURS (6 por defecto).
 *
 * El email va a quien creó el robot (o al dueño del workspace), en el idioma
 * con el que se guardó el robot por última vez (alert_locale). Si no sale y se
 * puede reintentar: el de falla deja libre el aviso (la próxima falla avisa) y
 * el de pausa lo reintenta el cron de robots (retryPauseAlerts).
 */
import { getDb, type RobotRow, type RobotRunTrigger } from './db';
import { appSender, emailContentKey, escapeHtml, renderBrandedHtml, sendEmail, type SendEmailResult } from './email';
import { EMAIL_THREW, emailRetryAfterFailure, logEmailGivenUp, pauseAfterEmailFailure, withinEmailRetry } from './email-retry';
import { siteUrl } from './board-urls';
import type { RobotOutputChange } from './robots-diff';
import en from '@/messages/en/robots.json';
import es from '@/messages/es/robots.json';
import pt from '@/messages/pt/robots.json';

type AlertStrings = typeof en.alertEmail;
type MailLocale = 'en' | 'es' | 'pt';

const STRINGS: Record<MailLocale, AlertStrings> = {
  en: en.alertEmail,
  es: { ...en.alertEmail, ...es.alertEmail },
  pt: { ...en.alertEmail, ...pt.alertEmail },
};

function fill(s: string, vars: Record<string, string>): string {
  let out = s;
  for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(v);
  return out;
}

export function alertThrottleMs(): number {
  const n = Number(process.env.ROBOTS_ALERT_THROTTLE_HOURS);
  return (Number.isFinite(n) && n >= 0 ? n : 6) * 3_600_000;
}

export type OutcomeAction = 'reset' | 'none' | 'alert' | 'pause';

/**
 * Qué hacer después de una corrida (sin efectos: lo testean los unit tests).
 * `failures` es el contador ya actualizado con esta corrida.
 */
export function decideOutcome(opts: {
  status: 'success' | 'failed';
  trigger: RobotRunTrigger;
  failures: number;
  pauseAfter: number;
  hasSchedule: boolean;
  enabled: boolean;
  alertsOn: boolean;
  lastAlertAt: string | null;
  now?: number;
}): OutcomeAction {
  if (opts.status === 'success') return 'reset';
  if (opts.trigger === 'manual') return 'none';
  if (opts.enabled && opts.hasSchedule && opts.pauseAfter > 0 && opts.failures >= opts.pauseAfter) return 'pause';
  if (!opts.alertsOn) return 'none';
  const now = opts.now ?? Date.now();
  if (opts.lastAlertAt && now - Date.parse(opts.lastAlertAt) < alertThrottleMs()) return 'none';
  return 'alert';
}

/** Errores que no son fallas del robot (lo apagó alguien): no cuentan. */
const NOT_A_FAILURE = new Set(['disabled']);

/** Errores de configuración: no se arreglan solos, repetirlos no sirve. */
const CONFIG_ERROR = /^(?:[\d.]+:\s*)?(credential_not_allowed|credential_with_script|credential_origin|credential_no_site|takeover_required|admin_only_login|missing_credential|missing_input|no_steps)$/;

/** Fallas automáticas iguales seguidas que pausan el schedule aunque el robot diga "nunca pausar". */
export const SAME_ERROR_PAUSE = 3;

/**
 * ¿Las últimas SAME_ERROR_PAUSE corridas automáticas fallaron con el mismo error de
 * configuración? Entonces se pausa el schedule: va a seguir fallando igual.
 */
async function repeatedConfigError(workspaceId: string, robotId: string): Promise<boolean> {
  const rows = (await getDb()
    .prepare(
      `SELECT status, error FROM robot_runs WHERE robot_id = ? AND user_id = ? AND trigger <> 'manual' AND status IN ('success', 'failed')
       ORDER BY created_at DESC, rowid DESC LIMIT ?`,
    )
    .all(robotId, workspaceId, SAME_ERROR_PAUSE)) as Array<{ status: string; error: string | null }>;
  if (rows.length < SAME_ERROR_PAUSE) return false;
  const first = rows[0].error ?? '';
  return CONFIG_ERROR.test(first) && rows.every((r) => r.status === 'failed' && (r.error ?? '') === first);
}

const NOTICE_MESSAGES = { en, es, pt } as const;

/**
 * A quién avisar: quien lanzó o armó, si sigue en el workspace y puede usar
 * Robots. Si no, el dueño del workspace.
 */
export async function noticeRecipient(workspaceId: string, personId: string | null | undefined): Promise<string | null> {
  if (!personId || personId === workspaceId) return workspaceId;
  const { canUseApp } = await import('./workspace');
  const m = (await getDb()
    .prepare('SELECT m.role, m.apps FROM teams t JOIN team_members m ON m.team_id = t.id WHERE t.owner_id = ? AND m.user_id = ? LIMIT 1')
    .get(workspaceId, personId)) as { role: string; apps: string | null } | undefined;
  return m && canUseApp({ role: m.role, apps: m.apps }, 'robots') ? personId : workspaceId;
}

/** Aviso en la app, en el idioma con el que se guardó el robot. */
export async function sendRobotNotice(
  row: Pick<RobotRow, 'id' | 'name' | 'alert_locale'>,
  to: string,
  key: 'batchPaused' | 'credentialMisuse' | 'credentialScript' | 'batchExpired' | 'takeover',
  href: string,
  sourceId: string,
  values: { count?: number; step?: string; actor?: string; age?: { unit: 'days' | 'hours'; count: number } },
): Promise<void> {
  const locale = row.alert_locale === 'es' || row.alert_locale === 'pt' ? row.alert_locale : 'en';
  type Notice = { title: string; body: string; bodyOne?: string; days?: string; dayOne?: string; hours?: string; hourOne?: string };
  const notices = NOTICE_MESSAGES[locale].notices as Record<string, Notice>;
  const texts = notices[key] ?? (NOTICE_MESSAGES.en.notices as Record<string, Notice>)[key];
  const age = values.age;
  const ageTemplate = !age ? '' : age.unit === 'days' ? (age.count === 1 ? texts.dayOne : texts.days) : age.count === 1 ? texts.hourOne : texts.hours;
  const ageText = age ? (ageTemplate ?? '').replace('{count}', String(age.count)) : '';
  const body = values.count === 1 && texts.bodyOne ? texts.bodyOne : texts.body;
  const { createNotification } = await import('./notifications');
  await createNotification({
    userId: to,
    type: 'robot_notice',
    title: texts.title.replace('{name}', row.name),
    body: body.replace('{count}', String(values.count ?? '')).replace('{step}', values.step ?? '').replace('{age}', ageText).replace('{actor}', values.actor ?? ''),
    href,
    sourceType: 'robot',
    sourceId,
  });
}

async function credentialNotice(workspaceId: string, robotId: string, error: string): Promise<void> {
  const key = /credential_with_script/.test(error) ? 'credentialScript' : 'credentialMisuse';
  const db = getDb();
  const res = await db
    .prepare('INSERT OR IGNORE INTO robot_runtime (key, value, updated_at) VALUES (?, ?, ?)')
    .run(`cred_notice:${robotId}`, '1', new Date().toISOString());
  if (res.changes !== 1) return;
  const row = (await db.prepare('SELECT * FROM robots WHERE id = ? AND user_id = ?').get(robotId, workspaceId)) as RobotRow | undefined;
  if (!row) return;
  const to = await noticeRecipient(workspaceId, row.created_by);
  if (to) await sendRobotNotice(row, to, key, `/app/robots/${robotId}`, `credential:${robotId}`, { step: error.split(':')[0] });
}

/**
 * Registra el resultado de una corrida terminada: contador de fallas, pausa y
 * email. Nunca tira (la corrida ya quedó guardada).
 */
export async function recordRobotOutcome(
  workspaceId: string,
  robotId: string,
  run: { id: string; trigger: RobotRunTrigger; status: 'success' | 'failed'; error: string | null },
): Promise<OutcomeAction> {
  try {
    const db = getDb();
    if (run.status === 'success') {
      await db
        .prepare('UPDATE robots SET consecutive_failures = 0 WHERE id = ? AND user_id = ? AND consecutive_failures <> 0')
        .run(robotId, workspaceId);
      return 'reset';
    }
    // Una credencial fuera de un campo no se arregla sola: no cuenta para la pausa ni manda
    // una alerta por corrida. Un solo aviso por robot, que dice qué cambiar.
    // Pero si es automática y se repite, el schedule se pausa sin otro aviso.
    if (/credential_not_allowed|credential_with_script/.test(run.error ?? '')) {
      await credentialNotice(workspaceId, robotId, run.error ?? '');
      if (run.trigger === 'manual') return 'none';
      await db
        .prepare('UPDATE robots SET consecutive_failures = consecutive_failures + 1 WHERE id = ? AND user_id = ?')
        .run(robotId, workspaceId);
      if (!(await repeatedConfigError(workspaceId, robotId))) return 'none';
      const ts = new Date().toISOString();
      const res = await db
        .prepare('UPDATE robots SET enabled = 0, next_run_at = NULL, paused_at = ? WHERE id = ? AND user_id = ? AND enabled = 1')
        .run(ts, robotId, workspaceId);
      return res.changes === 1 ? 'pause' : 'none';
    }
    if (run.trigger === 'manual' || NOT_A_FAILURE.has(run.error ?? '')) return 'none';
    await db
      .prepare('UPDATE robots SET consecutive_failures = consecutive_failures + 1 WHERE id = ? AND user_id = ?')
      .run(robotId, workspaceId);
    const row = (await db.prepare('SELECT * FROM robots WHERE id = ? AND user_id = ?').get(robotId, workspaceId)) as RobotRow | undefined;
    if (!row) return 'none';
    // Un robot que dice "nunca pausar" igual se pausa si repite el mismo error de configuración.
    const stuck = !(Number(row.pause_after) > 0) && (await repeatedConfigError(workspaceId, robotId));
    const action = decideOutcome({
      status: 'failed',
      trigger: run.trigger,
      failures: Number(row.consecutive_failures) || 0,
      pauseAfter: stuck ? SAME_ERROR_PAUSE : Number(row.pause_after) || 0,
      hasSchedule: !!row.schedule,
      enabled: row.enabled === 1,
      alertsOn: row.failure_alerts === 1,
      lastAlertAt: row.last_alert_at,
    });
    const ts = new Date().toISOString();
    if (action === 'pause') {
      // Compare-and-set: dos corridas que fallan juntas pausan (y avisan) una vez.
      const res = await db
        .prepare('UPDATE robots SET enabled = 0, next_run_at = NULL, paused_at = ?, last_alert_at = ? WHERE id = ? AND enabled = 1')
        .run(ts, ts, robotId);
      if (res.changes !== 1) return 'none';
      const sent = await sendRobotAlert(row, run, 'paused');
      // Pausado ya no corre solo: si el email no salió y se puede reintentar, lo reintenta el cron de robots.
      if (sent && !sent.ok) {
        if (sent.retryable) await queuePauseAlert(robotId, emailRetryAfterFailure({ since: ts, pausedAt: ts, run: { id: run.id, trigger: run.trigger, error: run.error } }));
        else logEmailGivenUp('robots-alert', sent);
      }
      return 'pause';
    }
    if (action === 'alert') {
      const cutoff = new Date(Date.now() - alertThrottleMs()).toISOString();
      const res = await db
        .prepare('UPDATE robots SET last_alert_at = ? WHERE id = ? AND (last_alert_at IS NULL OR last_alert_at < ?)')
        .run(ts, robotId, cutoff);
      if (res.changes !== 1) return 'none';
      const sent = await sendRobotAlert(row, run, 'failed');
      if (sent && !sent.ok) {
        // No salió y se puede reintentar: el aviso vuelve a quedar libre (si nadie lo tomó) y la próxima falla avisa.
        if (sent.retryable) await db.prepare('UPDATE robots SET last_alert_at = ? WHERE id = ? AND last_alert_at = ?').run(row.last_alert_at, robotId, ts);
        else logEmailGivenUp('robots-alert', sent);
      }
      return 'alert';
    }
    return action;
  } catch {
    return 'none';
  }
}

async function recipient(row: RobotRow, error?: string | null): Promise<string | null> {
  const db = getDb();
  // Lo de un creador sin permiso lo resuelve un admin: el aviso no va a esa persona.
  for (const id of /admin_only_login/.test(error ?? '') ? [row.user_id] : [row.created_by, row.user_id]) {
    if (!id) continue;
    const u = (await db.prepare('SELECT email FROM users WHERE id = ?').get(id)) as { email: string } | undefined;
    if (u?.email) return u.email;
  }
  return null;
}

export function robotRunUrl(locale: string, robotId: string): string {
  return `${siteUrl()}/${locale}/app/robots/${robotId}?tab=runs`;
}

async function sendRobotAlert(
  row: RobotRow,
  run: { id: string; trigger: RobotRunTrigger; error: string | null },
  kind: 'failed' | 'paused',
): Promise<SendEmailResult | null> {
  const to = await recipient(row, run.error);
  if (!to) return null;
  const locale: MailLocale = row.alert_locale === 'es' || row.alert_locale === 'pt' ? row.alert_locale : 'en';
  const s = STRINGS[locale];
  const vars = {
    robot: row.name,
    error: (run.error ?? 'failed').slice(0, 300),
    trigger: s.triggers[run.trigger as keyof typeof s.triggers] ?? run.trigger,
    count: String(Number(row.consecutive_failures) || 1),
    hours: String(Math.round(alertThrottleMs() / 3_600_000)),
  };
  const url = robotRunUrl(locale, row.id);
  const subject = fill(kind === 'paused' ? s.pausedSubject : s.failedSubject, vars);
  const lines = kind === 'paused' ? [fill(s.pausedBody, vars), fill(s.lastError, vars), s.pausedHow] : [fill(s.failedBody, vars), fill(s.streak, vars), fill(s.throttle, vars)];
  const mail = {
    subject,
    text: [...lines, '', `${s.cta}: ${url}`].join('\n'),
    html: renderBrandedHtml({
      heading: kind === 'paused' ? s.pausedHeading : s.failedHeading,
      eyebrow: 'zerosoft · robots',
      paragraphs: [...lines.map(escapeHtml), `<a href="${escapeHtml(url)}">${escapeHtml(s.cta)}</a>`],
    }),
  };
  // La clave es del robot, la corrida y lo que dice: un reintento del mismo aviso no se repite.
  return sendEmail({ to, ...mail, idempotencyKey: emailContentKey('robot-alert', [row.id, run.id, kind], { to, ...mail }) }).catch(() => EMAIL_THREW);
}

/** El aviso de pausa que no salió (robot_runtime, `pause_alert:<robot>`): desde cuándo, de qué pausa y qué corrida. */
interface PendingPauseAlert {
  since: string;
  pausedAt: string;
  run: { id: string; trigger: RobotRunTrigger; error: string | null };
  /** Fallas y cuándo toca el próximo intento (lib/email-retry.ts). */
  n?: number;
  next?: string;
}

const PAUSE_ALERT_PREFIX = 'pause_alert:';

async function queuePauseAlert(robotId: string, pending: PendingPauseAlert): Promise<void> {
  await getDb()
    .prepare('INSERT OR REPLACE INTO robot_runtime (key, value, updated_at) VALUES (?, ?, ?)')
    .run(`${PAUSE_ALERT_PREFIX}${robotId}`, JSON.stringify(pending), new Date().toISOString());
}

/**
 * Cron de robots: los emails de pausa que no salieron. Cada uno se reclama borrando su fila con compare-and-set; sale
 * si el robot sigue en esa misma pausa y no pasó un día (lib/email-retry.ts). Si vuelve a fallar y se puede
 * reintentar, queda para la próxima corrida; con Resend sin contestar, los demás esperan. Devuelve cuántos salieron.
 */
export async function retryPauseAlerts(now = new Date(), limit = 50): Promise<number> {
  const db = getDb();
  // Solo los que ya tocan, del más viejo al más nuevo: los que esperan su próximo intento no ocupan el lote.
  const rows = (await db
    .prepare(
      `SELECT key, value FROM robot_runtime WHERE key >= ? AND key < ?
       AND CASE WHEN json_valid(value) THEN COALESCE(json_extract(value, '$.next') <= ?, 1) ELSE 1 END
       ORDER BY updated_at LIMIT ?`,
    )
    .all(PAUSE_ALERT_PREFIX, `${PAUSE_ALERT_PREFIX}\uffff`, now.toISOString(), limit)) as Array<{ key: string; value: string }>;
  let sent = 0;
  for (const r of rows) {
    let pending: PendingPauseAlert | null = null;
    try {
      pending = JSON.parse(r.value) as PendingPauseAlert;
    } catch {
      pending = null;
    }
    // Todavía no toca (cada reintento más espaciado): queda como está.
    if (pending?.next && Date.parse(pending.next) > now.getTime()) continue;
    const claim = await db.prepare('DELETE FROM robot_runtime WHERE key = ? AND value = ?').run(r.key, r.value);
    if (claim.changes !== 1) continue;
    if (!pending?.run || !withinEmailRetry(pending.since, now)) continue;
    const robotId = r.key.slice(PAUSE_ALERT_PREFIX.length);
    const row = (await db.prepare('SELECT * FROM robots WHERE id = ?').get(robotId)) as RobotRow | undefined;
    // Ya no se manda: se reanudó (o se pausó de nuevo, con su propio aviso) o se borró.
    if (!row || row.enabled === 1 || row.paused_at !== pending.pausedAt) continue;
    const res = await sendRobotAlert(row, pending.run, 'paused');
    if (!res) continue;
    if (res.ok) {
      sent++;
      continue;
    }
    if (res.retryable) {
      await db
        .prepare('INSERT OR IGNORE INTO robot_runtime (key, value, updated_at) VALUES (?, ?, ?)')
        .run(r.key, JSON.stringify(emailRetryAfterFailure(pending, now)), now.toISOString());
    } else {
      logEmailGivenUp('robots-alert', res);
    }
    if (await pauseAfterEmailFailure(res)) break;
  }
  return sent;
}

// ---------- Email de cambios ----------

type ChangeStrings = typeof en.changeEmail;
const CHANGE_STRINGS: Record<MailLocale, ChangeStrings> = {
  en: en.changeEmail,
  es: { ...en.changeEmail, ...es.changeEmail },
  pt: { ...en.changeEmail, ...pt.changeEmail },
};

/** Emails de cambios por robot y día (ROBOTS_CHANGE_EMAILS_PER_DAY, 24). */
export function changeEmailsPerDay(): number {
  const n = Number(process.env.ROBOTS_CHANGE_EMAILS_PER_DAY);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 24;
}

const cellText = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
};

/** Una fila como "col: valor · col: valor" (recortada). */
function rowLine(v: unknown): string {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    return Object.entries(v as Record<string, unknown>)
      .slice(0, 6)
      .map(([k, x]) => `${k}: ${cellText(x).slice(0, 80)}`)
      .join(' · ')
      .slice(0, 400);
  }
  return cellText(v).slice(0, 400);
}

/**
 * Texto y HTML del email de cambios: filas nuevas (verde), filas que ya no
 * están (rojo) y valores que cambiaron (antes → después). Puro: lo testean
 * los unit tests.
 */
export function renderChangeEmail(
  locale: MailLocale,
  robotName: string,
  changes: readonly RobotOutputChange[],
  url: string,
): { subject: string; text: string; html: string } {
  const s = CHANGE_STRINGS[locale];
  const intro = fill(s.body, { robot: robotName });
  const text: string[] = [intro];
  const html: string[] = [escapeHtml(intro)];
  const line = (color: string, sign: string, body: string) =>
    `<span style="display:block;padding:2px 6px;margin:2px 0;background:${color};">${sign} ${escapeHtml(body)}</span>`;
  for (const c of changes.slice(0, 20)) {
    if (c.kind === 'rows') {
      const summary = fill(s.rows, { added: String(c.addedCount), removed: String(c.removedCount) });
      text.push(`${c.key}: ${summary}`);
      const parts = [`<strong>${escapeHtml(c.key)}</strong> · ${escapeHtml(summary)}`];
      for (const r of c.added.slice(0, 10)) {
        text.push(`  + ${rowLine(r)}`);
        parts.push(line('#e7f6ec', '+', rowLine(r)));
      }
      for (const r of c.removed.slice(0, 10)) {
        text.push(`  - ${rowLine(r)}`);
        parts.push(line('#fdecec', '−', rowLine(r)));
      }
      if (c.added.length > 10 || c.removed.length > 10 || c.addedCount > c.added.length || c.removedCount > c.removed.length) {
        parts.push(escapeHtml(s.more));
      }
      html.push(parts.join(''));
    } else if (c.kind === 'changed') {
      text.push(`${c.key}: ${rowLine(c.before)} → ${rowLine(c.after)}`);
      html.push(`<strong>${escapeHtml(c.key)}</strong>${line('#fdecec', '−', rowLine(c.before))}${line('#e7f6ec', '+', rowLine(c.after))}`);
    } else if (c.kind === 'added') {
      text.push(`${c.key}: + ${rowLine(c.after)}`);
      html.push(`<strong>${escapeHtml(c.key)}</strong>${line('#e7f6ec', '+', rowLine(c.after))}`);
    } else {
      text.push(`${c.key}: - ${rowLine(c.before)}`);
      html.push(`<strong>${escapeHtml(c.key)}</strong>${line('#fdecec', '−', rowLine(c.before))}`);
    }
  }
  text.push('', `${s.cta}: ${url}`, '', s.footer);
  html.push(`<a href="${escapeHtml(url)}">${escapeHtml(s.cta)}</a>`, escapeHtml(s.footer));
  return {
    subject: fill(s.subject, { robot: robotName }),
    text: text.join('\n'),
    html: renderBrandedHtml({ heading: s.heading, eyebrow: 'zerosoft · robots', paragraphs: html }),
  };
}

/** Emails (lowercase) de las personas del workspace: dueño y miembros del equipo. */
export async function workspaceMemberEmails(workspaceId: string): Promise<Set<string>> {
  const rows = (await getDb()
    .prepare(
      `SELECT lower(u.email) AS email FROM users u
       WHERE u.id = ?
          OR u.id IN (SELECT m.user_id FROM team_members m JOIN teams t ON t.id = m.team_id WHERE t.owner_id = ?)`,
    )
    .all(workspaceId, workspaceId)) as Array<{ email: string | null }>;
  return new Set(rows.map((r) => r.email).filter((e): e is string => !!e));
}

/**
 * Manda el email de cambios, SOLO a personas del workspace (los destinatarios
 * elegidos que no son del workspace se descartan; sin ninguno, a quien creó el
 * robot). Tope diario por robot y por workspace. Remitente de la app
 * (appSender). Devuelve a cuántos salió (los que fallaron no cuentan). Nunca tira.
 */
export async function sendChangeEmail(
  row: RobotRow,
  changes: readonly RobotOutputChange[],
  to: readonly string[],
  opts: { runId?: string } = {},
): Promise<number> {
  try {
    if (!changes.length) return 0;
    let recipients: string[];
    if (to.length) {
      const members = await workspaceMemberEmails(row.user_id);
      recipients = [...new Set(to.map((a) => a.trim()).filter((a) => members.has(a.toLowerCase())))];
    } else {
      const own = await recipient(row);
      recipients = own ? [own] : [];
    }
    if (!recipients.length) return 0;
    if (process.env.RATE_LIMIT_DISABLED !== 'true') {
      const { rateLimit } = await import('./rate-limit');
      const perRobot = await rateLimit(`robot-change-email:${row.id}`, changeEmailsPerDay(), 86_400);
      if (!perRobot.ok) return 0;
      // Tope por workspace: un workspace con muchos robots no inunda casillas.
      const perWs = await rateLimit(`robot-change-email-ws:${row.user_id}`, changeEmailsPerDay() * 10, 86_400);
      if (!perWs.ok) return 0;
    }
    const locale: MailLocale = row.alert_locale === 'es' || row.alert_locale === 'pt' ? row.alert_locale : 'en';
    const mail = renderChangeEmail(locale, row.name, changes, `${siteUrl()}/${locale}/app/robots/${row.id}?tab=data`);
    let sent = 0;
    // Después de un corte por tiempo, los demás se intentan con un límite corto: con Resend sin contestar, la corrida
    // del robot no espera el límite entero por cada destinatario.
    let slow = false;
    for (const addr of recipients.slice(0, 10)) {
      // Solo cuenta lo que salió. La clave es de la corrida y lo que dice: la misma corrida procesada dos veces no
      // manda dos veces.
      const res = await sendEmail({
        to: addr,
        from: appSender(),
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        ...(slow ? { timeoutMs: 2_000 } : {}),
        ...(opts.runId ? { idempotencyKey: emailContentKey('robot-change', [row.id, opts.runId], { from: appSender(), to: addr, ...mail }) } : {}),
      }).catch(() => EMAIL_THREW);
      if (res.ok) {
        sent += 1;
        continue;
      }
      if (res.code === 'timeout' || res.code === 'network') slow = true;
      if (!res.retryable) logEmailGivenUp('robots-change-email', res);
    }
    return sent;
  } catch {
    return 0;
  }
}
