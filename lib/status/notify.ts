import { appSender, emailAccepted, sendEmail } from '@/lib/email';
import { EMAIL_THREW, logEmailGivenUp, pauseAfterEmailFailure, withinEmailRetry } from '@/lib/email-retry';
import { getDb } from '@/lib/db';
import type { CheckResult } from './checks';
import { STATUS_COMPONENTS } from './components';
import { NOTIFY_COOLDOWN_MS, NOTIFY_MAX_PER_HOUR, type Notification } from './store';
import { redactSecrets } from './redact';

/**
 * Emails de alerta al dueño (ALERT_EMAIL, uno o varios separados por coma).
 *
 * Límites, guardados en la base con compare-and-set (sirven entre instancias):
 * - apertura/reapertura: una vez cada 30 min por incidente (notified_at);
 * - "empeoró": siempre (la severidad solo sube: una vez por vuelta);
 * - resuelto: solo si se avisó la apertura (así no llega un "resuelto" de algo
 *   que nadie supo que estaba roto);
 * - tope global de 20 por hora (status_meta.notify_hour/notify_count).
 * Resend además no repite un envío con la misma Idempotency-Key (la del minuto
 * del primer intento, también en los reintentos). Un email que no salió y se
 * puede reintentar queda en status_incidents.notify_retry (retryStatusAlerts).
 */

function recipients(): string[] {
  return (process.env.ALERT_EMAIL ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
}

function siteUrl(): string {
  return (process.env.STATUS_SITE_URL || process.env.NEXTAUTH_URL || 'https://zerosoft.ai').replace(/\/+$/, '');
}

async function claimGlobal(now: number): Promise<boolean> {
  const hour = Math.floor(now / 3_600_000);
  const r = await getDb()
    .prepare(
      `UPDATE status_meta SET notify_count = CASE WHEN notify_hour = ? THEN notify_count + 1 ELSE 1 END, notify_hour = ?
       WHERE id = 1 AND (notify_hour <> ? OR notify_count < ?)`,
    )
    .run(hour, hour, hour, NOTIFY_MAX_PER_HOUR);
  return r.changes === 1;
}

function minutes(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  return m < 120 ? `${m} min` : `${Math.round(m / 6) / 10} h`;
}

export function alertEmail(n: Notification, now: number): { subject: string; text: string } {
  const head =
    n.kind === 'resolve'
      ? `Resolved: ${n.component.label} (after ${minutes(now - n.startedAt)})`
      : n.kind === 'reopen'
        ? `Failing again: ${n.component.label} is ${n.severity}`
        : n.kind === 'worse'
          ? `Worse: ${n.component.label} is now ${n.severity}`
          : `${n.severity === 'unknown' ? 'No reports' : n.severity === 'down' ? 'Down' : 'Degraded'}: ${n.component.label}`;
  const lines = [
    head,
    '',
    `Component: ${n.component.label} (${n.component.id})`,
    `Status: ${n.severity}`,
    `Incident: ${n.incidentId}`,
    `Started: ${new Date(n.startedAt).toISOString()}`,
  ];
  if (n.error) lines.push('', 'Error:', redactSecrets(n.error));
  if (n.detail) lines.push('', `Detail: ${redactSecrets(n.detail, 300)}`);
  lines.push(
    '',
    `Open incidents (Bearer STATUS_AGENT_TOKEN): ${siteUrl()}/api/status/incidents?state=open`,
    `Public page: ${siteUrl()}/status`,
  );
  return { subject: `[zerosoft status] ${head}`, text: lines.join('\n') };
}

/** Devuelve el lugar del tope global si en esta hora no salió nada (lo que reintenta después toma el suyo). */
async function releaseGlobal(now: number): Promise<void> {
  const hour = Math.floor(now / 3_600_000);
  await getDb().prepare('UPDATE status_meta SET notify_count = notify_count - 1 WHERE id = 1 AND notify_hour = ? AND notify_count > 0').run(hour);
}

/**
 * Una notificación que no salió y se puede reintentar (status_incidents.notify_retry, una lista JSON en orden): lo
 * necesario para armar el mismo email (y la misma clave de Resend, la del minuto del primer intento).
 */
interface PendingAlert {
  kind: Notification['kind'];
  at: number;
  component: string;
  severity: Notification['severity'];
  error: string | null;
  detail: string | null;
  startedAt: number;
}

function parsePending(raw: unknown): PendingAlert[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const v = JSON.parse(raw) as PendingAlert[];
    return Array.isArray(v) ? v.filter((p) => p && typeof p.at === 'number' && typeof p.kind === 'string') : [];
  } catch {
    return [];
  }
}

/** Suma notificaciones pendientes al incidente, en orden (compare-and-set sobre lo que había). */
async function queuePending(incidentId: string, add: PendingAlert[]): Promise<void> {
  const db = getDb();
  for (let i = 0; i < 3; i++) {
    const row = (await db.prepare('SELECT notify_retry FROM status_incidents WHERE id = ?').get(incidentId)) as { notify_retry: string | null } | undefined;
    if (!row) return;
    const next = JSON.stringify([...parsePending(row.notify_retry), ...add].slice(-10));
    const res = await db.prepare('UPDATE status_incidents SET notify_retry = ? WHERE id = ? AND notify_retry IS ?').run(next, incidentId, row.notify_retry);
    if (res.changes === 1) return;
  }
}

/**
 * El email de una notificación a cada dirección, con la clave de Resend de su minuto: el mismo email reintentado no
 * sale dos veces a quien ya lo recibió. `accepted` si le llegó a alguien; `retry` si a alguien le falló y se puede
 * reintentar; `down` si Resend no contesta.
 */
async function sendAlert(n: Notification, at: number, to: string[]): Promise<{ accepted: boolean; retry: boolean; down: boolean }> {
  const { subject, text } = alertEmail(n, at);
  const minute = Math.floor(at / 60_000);
  const out = { accepted: false, retry: false, down: false };
  for (const addr of to) {
    const res = await sendEmail({ to: addr, from: appSender(), subject, text, idempotencyKey: `status-${n.incidentId}-${n.kind}-${minute}-${addr}` }).catch(() => EMAIL_THREW);
    // Un 409 de clave ya usada: un intento anterior de este mismo email llegó a Resend.
    if (emailAccepted(res)) {
      out.accepted = true;
      continue;
    }
    if (res.retryable) out.retry = true;
    else logEmailGivenUp('status-alert', res);
    if (await pauseAfterEmailFailure(res)) {
      out.down = true;
      out.retry = true;
      break;
    }
  }
  return out;
}

/**
 * Manda (o no, por los límites) el email de una notificación. true si salió.
 *
 * Si no salió a nadie, el lugar del tope global vuelve; si además lo frenó el tope, notified_at también vuelve atrás
 * (compare-and-set): nadie supo de la apertura y el "resuelto" no sale solo. Si falló y se puede reintentar, queda en
 * notify_retry y el cron lo manda en un próximo minuto con la misma clave (retryStatusAlerts); lo rechazado no se
 * reintenta. Mientras el incidente tenga algo pendiente, lo nuevo se suma detrás para que lleguen en orden.
 */
export async function deliver(n: Notification, now: number): Promise<boolean> {
  const to = recipients();
  if (!to.length) return false;
  const db = getDb();
  const row = (await db
    .prepare(
      "SELECT notified_at, notify_retry, (SELECT MAX(at) FROM status_incident_notes WHERE incident_id = ? AND kind IN ('opened', 'reopened')) AS opened_at FROM status_incidents WHERE id = ?",
    )
    .get(n.incidentId, n.incidentId)) as { notified_at?: number | null; notify_retry?: string | null; opened_at?: number | null } | undefined;
  const prev = row?.notified_at ?? null;
  if (n.kind === 'resolve') {
    // Solo si se avisó esta vuelta (la apertura o la última reapertura): los emails van de a pares.
    if (!prev || Number(prev) < Number(row?.opened_at ?? 0)) return false;
  } else {
    const claim = await db
      .prepare('UPDATE status_incidents SET notified_at = ? WHERE id = ? AND (notified_at IS NULL OR notified_at < ?) AND notified_at IS ?')
      // "Empeoró" (p. ej. el disco pasó de 90 % a lleno) sale siempre: la severidad solo sube, así que es una vez por vuelta.
      .run(now, n.incidentId, n.kind === 'worse' ? now + 1 : now - NOTIFY_COOLDOWN_MS, prev);
    if (claim.changes !== 1) return false;
  }
  const pending: PendingAlert = { kind: n.kind, at: now, component: n.component.id, severity: n.severity, error: n.error, detail: n.detail, startedAt: n.startedAt };
  if (parsePending(row?.notify_retry).length) {
    await queuePending(n.incidentId, [pending]);
    return false;
  }
  if (!(await claimGlobal(now))) {
    if (n.kind !== 'resolve') await db.prepare('UPDATE status_incidents SET notified_at = ? WHERE id = ? AND notified_at = ?').run(prev, n.incidentId, now);
    return false;
  }
  const res = await sendAlert(n, now, to);
  if (!res.accepted) await releaseGlobal(now);
  if (res.retry) await queuePending(n.incidentId, [pending]);
  return res.accepted;
}

/**
 * Cron de status: las notificaciones que no salieron y se pueden reintentar, en orden y hasta un día después del
 * primer intento (la clave de Resend dura 24 h). Cada incidente se reclama vaciando notify_retry con compare-and-set;
 * lo que vuelve a fallar se devuelve. Respeta el tope global por hora. Devuelve cuántas salieron.
 */
export async function retryStatusAlerts(now: number): Promise<number> {
  const to = recipients();
  if (!to.length) return 0;
  const db = getDb();
  const rows = (await db.prepare('SELECT id, notify_retry FROM status_incidents WHERE notify_retry IS NOT NULL LIMIT 20').all()) as Array<{ id: string; notify_retry: string }>;
  let sent = 0;
  let stop = false;
  for (const r of rows) {
    const claim = await db.prepare('UPDATE status_incidents SET notify_retry = NULL WHERE id = ? AND notify_retry = ?').run(r.id, r.notify_retry);
    if (claim.changes !== 1) continue;
    const items = parsePending(r.notify_retry).filter((p) => withinEmailRetry(p.at, new Date(now)));
    const left: PendingAlert[] = [];
    for (const p of items) {
      const component = STATUS_COMPONENTS.find((c) => c.id === p.component);
      if (!component) continue;
      if (stop || left.length || !(await claimGlobal(now))) {
        left.push(p);
        stop = true;
        continue;
      }
      const res = await sendAlert({ kind: p.kind, incidentId: r.id, component, severity: p.severity, error: p.error, detail: p.detail, startedAt: p.startedAt }, p.at, to);
      if (res.accepted) sent++;
      else await releaseGlobal(now);
      if (res.retry) left.push(p);
      if (res.down) stop = true;
    }
    if (left.length) await queuePending(r.id, left);
  }
  return sent;
}

/**
 * La base no responde: no hay estado ni límites guardados. Un email directo con
 * todos los chequeos, una vez por franja de 3 horas (Idempotency-Key de Resend,
 * que dura 24 h).
 */
export async function sendFallbackAlert(dbError: string, checks: Record<string, CheckResult>, now: number): Promise<void> {
  const to = recipients();
  if (!to.length) return;
  const bucket = Math.floor(now / (3 * 3_600_000));
  const lines = [
    'The status cron could not read or write its database, so incidents are not being tracked.',
    '',
    'Database error:',
    redactSecrets(dbError),
    '',
    'Checks this minute:',
    ...Object.entries(checks).map(([id, r]) => `- ${id}: ${r.status}${r.error ? ` (${redactSecrets(r.error, 300)})` : ''}`),
    '',
    'This email repeats at most every 3 hours while the database stays unavailable.',
  ];
  for (const addr of to) {
    await sendEmail({ to: addr, from: appSender(), subject: '[zerosoft status] Database unavailable: monitoring cannot store results', text: lines.join('\n'), idempotencyKey: `status-db-fallback-${bucket}-${addr}` });
  }
}
