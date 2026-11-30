/**
 * Emails de avisos del CRM, Hiring, Robots, Status y la lista de espera cuando Resend falla. Si se puede reintentar
 * (se cortó por tiempo, Resend caído o con límite), el email sale en la próxima corrida, con la misma clave si el
 * contenido no cambió, y el aviso en la app no se repite; si Resend lo rechazó, no se reintenta; lo que salió no sale
 * dos veces. Los reintentos pasan por los mismos chequeos (tarea hecha, robot reanudado: ya no sale).
 *
 * Los crons miran todas las filas de la base compartida de los tests: cada test mira solo sus destinatarios.
 * Datos inventados.
 */
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, type RobotRow } from '@/lib/db';
import type { SendEmailResult } from '@/lib/email';
import { createActivity } from '@/lib/crm';
import { fireTaskReminders } from '@/lib/crm-task-reminders';
import { runTaskDigests, setTaskDigest } from '@/lib/crm-task-digest';
import { createRobot, updateRobot } from '@/lib/robots';
import { recordRobotOutcome, retryPauseAlerts, sendChangeEmail } from '@/lib/robots-alerts';
import { deliver, retryStatusAlerts } from '@/lib/status/notify';
import { NOTIFY_MAX_PER_HOUR } from '@/lib/status/store';
import { STATUS_COMPONENTS } from '@/lib/status/components';
import { notifyLiveApps } from '@/lib/waitlist';
import { addMember } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import { createJob, ensureSettings, listStages, setTeam, updateJob, updateSettings } from '@/lib/hiring/core';
import { applyPublic, moveApplication } from '@/lib/hiring/candidates';
import { sendFeedbackReminders } from '@/lib/hiring/evaluation';
import { makeUser } from './helpers';

process.env.UPLOADS_DIR = path.join(os.tmpdir(), `zs-notify-retry-uploads-${process.pid}`);

type Sent = { to: string; subject: string; text: string; idempotencyKey?: string };
const mail = vi.hoisted(() => ({
  sent: [] as Sent[],
  tried: [] as Sent[],
  fail: null as ((to: string) => SendEmailResult | null) | null,
}));
vi.mock('@/lib/email', async (orig) => ({
  ...(await orig<typeof import('@/lib/email')>()),
  sendEmail: async (opts: Sent): Promise<SendEmailResult> => {
    mail.tried.push(opts);
    const failed = mail.fail?.(opts.to);
    if (failed) return failed;
    mail.sent.push(opts);
    return { ok: true, provider: 'resend' };
  },
}));

const TIMEOUT: SendEmailResult = { ok: false, provider: 'resend', error: 'resend_timeout', code: 'timeout', retryable: true };
const PROVIDER: SendEmailResult = { ok: false, provider: 'resend', error: 'resend_500', status: 500, code: 'provider', retryable: true };
const REJECTED: SendEmailResult = { ok: false, provider: 'resend', error: 'invalid', status: 422, code: 'rejected', retryable: false };

const triedTo = (to: string) => mail.tried.filter((m) => m.to === to);
const sentTo = (to: string) => mail.sent.filter((m) => m.to === to);
const failFor = (to: string | string[], res: SendEmailResult) => {
  const set = new Set(Array.isArray(to) ? to : [to]);
  mail.fail = (addr) => (set.has(addr) ? res : null);
};

beforeEach(() => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  mail.sent = [];
  mail.tried = [];
  mail.fail = null;
});

// ---------- CRM ----------

async function crmNotices(taskId: string): Promise<number> {
  const r = (await getDb().prepare("SELECT COUNT(*) AS n FROM notifications WHERE type = 'crm_task_reminder' AND source_id = ?").get(taskId)) as { n: number };
  return Number(r.n);
}

describe('CRM: recordatorio de una tarea', () => {
  it('un corte por tiempo: el aviso en la app sale una vez y el email en el próximo minuto, con la misma clave', async () => {
    const owner = await makeUser('rty-crm');
    const task = await createActivity(owner.id, { type: 'task', subject: 'Llamar', reminderAt: '2020-03-01 09:00' });
    failFor(owner.email, TIMEOUT);
    await fireTaskReminders({ now: new Date('2020-03-01T09:01:00Z') });
    expect(triedTo(owner.email)).toHaveLength(1);
    const key = triedTo(owner.email)[0].idempotencyKey;
    expect(key).toMatch(/^crm-task-reminder\//);
    expect(await crmNotices(task.id)).toBe(1);
    mail.fail = null;
    await fireTaskReminders({ now: new Date('2020-03-01T09:02:00Z') });
    expect(sentTo(owner.email)).toHaveLength(1);
    expect(sentTo(owner.email)[0].idempotencyKey).toBe(key);
    expect(await crmNotices(task.id)).toBe(1);
    await fireTaskReminders({ now: new Date('2020-03-01T09:03:00Z') });
    expect(sentTo(owner.email)).toHaveLength(1);
    // El recordatorio sigue marcado como enviado (el aviso en la app salió).
    const row = (await getDb().prepare('SELECT reminder_sent_at, reminder_email_retry FROM crm_activities WHERE id = ?').get(task.id)) as Record<string, string | null>;
    expect(row.reminder_sent_at).toBeTruthy();
    expect(row.reminder_email_retry).toBeNull();
  });

  it('rechazado no se reintenta; una tarea completada antes del reintento tampoco recibe el email', async () => {
    const owner = await makeUser('rty-crm-rej');
    await createActivity(owner.id, { type: 'task', subject: 'Rechazada', reminderAt: '2020-03-02 09:00' });
    failFor(owner.email, REJECTED);
    await fireTaskReminders({ now: new Date('2020-03-02T09:01:00Z') });
    mail.fail = null;
    await fireTaskReminders({ now: new Date('2020-03-02T09:02:00Z') });
    expect(triedTo(owner.email)).toHaveLength(1);
    expect(sentTo(owner.email)).toHaveLength(0);

    const done = await createActivity(owner.id, { type: 'task', subject: 'Se completa', reminderAt: '2020-03-02 10:00' });
    failFor(owner.email, PROVIDER);
    await fireTaskReminders({ now: new Date('2020-03-02T10:01:00Z') });
    await getDb().prepare('UPDATE crm_activities SET done = 1 WHERE id = ?').run(done.id);
    mail.fail = null;
    await fireTaskReminders({ now: new Date('2020-03-02T10:02:00Z') });
    expect(triedTo(owner.email)).toHaveLength(2);
    expect(sentTo(owner.email)).toHaveLength(0);
  });
});

describe('CRM: email diario de tareas', () => {
  const enabled: string[] = [];
  // La base es compartida: el email diario queda apagado para que otros tests del cron no lo encuentren.
  afterEach(async () => {
    for (const id of enabled.splice(0)) await setTaskDigest(id, id, false);
  });

  async function digestFor(label: string) {
    const u = await makeUser(label);
    await setTaskDigest(u.id, u.id, true);
    enabled.push(u.id);
    await createActivity(u.id, { type: 'task', subject: 'Vencida', dueAt: '2020-01-01 10:00' });
    return u;
  }

  it('un corte por tiempo: la próxima hora del mismo día lo manda con la misma clave, una sola vez', async () => {
    const a = await digestFor('rty-digest-a');
    failFor(a.email, TIMEOUT);
    expect(await runTaskDigests({ now: new Date('2026-06-01T08:10:00Z') })).toBeGreaterThanOrEqual(0);
    expect(triedTo(a.email)).toHaveLength(1);
    expect(sentTo(a.email)).toHaveLength(0);
    const key = triedTo(a.email)[0].idempotencyKey;
    expect(key).toMatch(/^crm-task-digest\//);
    mail.fail = null;
    await runTaskDigests({ now: new Date('2026-06-01T09:10:00Z') });
    expect(sentTo(a.email)).toHaveLength(1);
    expect(sentTo(a.email)[0].idempotencyKey).toBe(key);
    await runTaskDigests({ now: new Date('2026-06-01T10:10:00Z') });
    expect(sentTo(a.email)).toHaveLength(1);
  });

  it('rechazado: no se reintenta ese día', async () => {
    const b = await digestFor('rty-digest-b');
    failFor(b.email, REJECTED);
    await runTaskDigests({ now: new Date('2026-06-02T08:10:00Z') });
    mail.fail = null;
    await runTaskDigests({ now: new Date('2026-06-02T09:10:00Z') });
    expect(triedTo(b.email)).toHaveLength(1);
    expect(sentTo(b.email)).toHaveLength(0);
  });
});

// ---------- Robots ----------

async function scheduledRobot(ws: string, pauseAfter = 3): Promise<string> {
  const r = await createRobot(ws, ws, { name: 'Price check' });
  if (!r.ok) throw new Error(r.error);
  await updateRobot(ws, r.robot.id, { enabled: true, schedule: { mode: 'daily', time: '09:00', timezone: 'UTC', every: 24, unit: 'hours' }, pauseAfter, locale: 'en' });
  return r.robot.id;
}

const failedRun = (id: string) => ({ id, trigger: 'schedule' as const, status: 'failed' as const, error: '1: action_timeout' });

describe('Robots: emails de falla y de pausa', () => {
  // La base es compartida: los robots de estos tests quedan apagados para que el cron de otros tests no los corra.
  afterEach(async () => {
    await getDb().prepare("UPDATE robots SET enabled = 0, next_run_at = NULL WHERE name = 'Price check' AND user_id IN (SELECT id FROM users WHERE id LIKE 'rty-robot%')").run();
  });

  it('falla: si el email no salió, la próxima falla vuelve a avisar; si salió, espera el tope de horas', async () => {
    const user = await makeUser('rty-robot');
    const id = await scheduledRobot(user.id, 0);
    failFor(user.email, TIMEOUT);
    expect(await recordRobotOutcome(user.id, id, failedRun('run-1'))).toBe('alert');
    const after = (await getDb().prepare('SELECT last_alert_at FROM robots WHERE id = ?').get(id)) as { last_alert_at: string | null };
    expect(after.last_alert_at).toBeNull();
    mail.fail = null;
    await recordRobotOutcome(user.id, id, failedRun('run-2'));
    expect(sentTo(user.email)).toHaveLength(1);
    await recordRobotOutcome(user.id, id, failedRun('run-3'));
    expect(sentTo(user.email)).toHaveLength(1);
  });

  it('falla rechazada: no se reintenta en cada corrida', async () => {
    const user = await makeUser('rty-robot-rej');
    const id = await scheduledRobot(user.id, 0);
    failFor(user.email, REJECTED);
    await recordRobotOutcome(user.id, id, failedRun('run-1'));
    await recordRobotOutcome(user.id, id, failedRun('run-2'));
    expect(triedTo(user.email)).toHaveLength(1);
  });

  it('pausa: el robot queda pausado y el email lo reintenta el cron con la misma clave; reanudado, ya no', async () => {
    const user = await makeUser('rty-robot-pause');
    const id = await scheduledRobot(user.id, 1);
    failFor(user.email, TIMEOUT);
    expect(await recordRobotOutcome(user.id, id, failedRun('run-p1'))).toBe('pause');
    const paused = (await getDb().prepare('SELECT enabled FROM robots WHERE id = ?').get(id)) as { enabled: number };
    expect(paused.enabled).toBe(0);
    const key = triedTo(user.email)[0].idempotencyKey;
    expect(key).toMatch(/^robot-alert\//);
    mail.fail = null;
    // Cada reintento más espaciado: el primero, al minuto.
    await retryPauseAlerts(new Date(Date.now() + 30_000));
    expect(sentTo(user.email)).toHaveLength(0);
    await retryPauseAlerts(new Date(Date.now() + 61_000));
    expect(sentTo(user.email)).toHaveLength(1);
    expect(sentTo(user.email)[0].idempotencyKey).toBe(key);
    await retryPauseAlerts(new Date(Date.now() + 120_000));
    expect(sentTo(user.email)).toHaveLength(1);

    // Otra pausa que falla, pero el robot se reanuda antes del reintento.
    const other = await scheduledRobot(user.id, 1);
    failFor(user.email, PROVIDER);
    await recordRobotOutcome(user.id, other, failedRun('run-p2'));
    await updateRobot(user.id, other, { enabled: true });
    mail.fail = null;
    await retryPauseAlerts(new Date(Date.now() + 61_000));
    expect(sentTo(user.email)).toHaveLength(1);
  });

  it('email de cambios: solo cuenta lo que salió, y un corte por tiempo no deja sin email a los demás', async () => {
    const user = await makeUser('rty-robot-change');
    const mate = await makeUser('rty-robot-change-mate');
    const team = await ensureWorkspace(user.id);
    await addMember(team.id, mate.id, 'member');
    const id = await scheduledRobot(user.id, 0);
    const row = (await getDb().prepare('SELECT * FROM robots WHERE id = ?').get(id)) as RobotRow;
    const changes = [{ key: 'price', kind: 'added' as const, after: 10 }];
    failFor(user.email, TIMEOUT);
    expect(await sendChangeEmail(row, changes, [user.email, mate.email], { runId: 'run-c0' })).toBe(1);
    expect(sentTo(mate.email)).toHaveLength(1);
    // Después del corte por tiempo, el siguiente se intenta con un límite corto (no espera el entero por cada uno).
    expect((triedTo(user.email)[0] as { timeoutMs?: number }).timeoutMs).toBeUndefined();
    expect((triedTo(mate.email)[0] as { timeoutMs?: number }).timeoutMs).toBe(2_000);
    mail.sent = [];
    mail.tried = [];
    expect(await sendChangeEmail(row, changes, [], { runId: 'run-c1' })).toBe(0);
    mail.fail = null;
    expect(await sendChangeEmail(row, changes, [], { runId: 'run-c1' })).toBe(1);
    expect(sentTo(user.email)[0].idempotencyKey).toBe(triedTo(user.email)[0].idempotencyKey);
  });
});

// ---------- Hiring ----------

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n', 'latin1');

async function hiringSetup(label: string) {
  const o = await makeUser(`${label}-owner`);
  const team = await ensureWorkspace(o.id);
  const interviewer = await makeUser(`${label}-int`);
  await addMember(team.id, interviewer.id, 'member');
  const owner = { ws: o.id, person: o.id, admin: true };
  const settings = await ensureSettings(o.id);
  await updateSettings(owner, { published: true });
  const detail = await createJob(owner, { title: `Engineer ${crypto.randomUUID().slice(0, 6)}`, description: 'Role', questions: [] });
  await setTeam(owner, detail.job.id, [{ userId: interviewer.id, role: 'interviewer' }]);
  await updateJob(owner, detail.job.id, { status: 'published' });
  const { applicationId } = await applyPublic(
    settings.handle,
    detail.job.slug,
    { name: 'Test Candidate', email: `cand-${crypto.randomUUID().slice(0, 8)}@example.test`, phone: '', linkedin: '', answers: {}, consent: true, keepConsent: false, utm: {}, referrer: '', source: null },
    { bytes: PDF, filename: 'cv.pdf' },
  );
  const interview = (await listStages(detail.job.id)).find((st) => st.kind === 'interview')!;
  await moveApplication(owner, applicationId, interview.id);
  return { interviewer, applicationId };
}

describe('Hiring: recordatorio de scorecard', () => {
  it('un corte por tiempo: el email sale en el próximo tick, sin repetir el aviso; rechazado no se reintenta', async () => {
    const s = await hiringSetup('rty-hire');
    const t1 = new Date(Date.now() + 2 * 86_400_000);
    failFor(s.interviewer.email, TIMEOUT);
    await sendFeedbackReminders(t1);
    expect(triedTo(s.interviewer.email)).toHaveLength(1);
    const key = triedTo(s.interviewer.email)[0].idempotencyKey;
    mail.fail = null;
    await sendFeedbackReminders(new Date(t1.getTime() + 3_600_000));
    expect(sentTo(s.interviewer.email)).toHaveLength(1);
    expect(sentTo(s.interviewer.email)[0].idempotencyKey).toBe(key);
    const notices = (await getDb()
      .prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND source_id = ? AND body = 'scorecard'")
      .get(s.interviewer.id, s.applicationId)) as { n: number };
    expect(Number(notices.n)).toBe(1);
    await sendFeedbackReminders(new Date(t1.getTime() + 2 * 3_600_000));
    expect(sentTo(s.interviewer.email)).toHaveLength(1);

    const r = await hiringSetup('rty-hire-rej');
    failFor(r.interviewer.email, REJECTED);
    await sendFeedbackReminders(t1);
    mail.fail = null;
    await sendFeedbackReminders(new Date(t1.getTime() + 3_600_000));
    expect(triedTo(r.interviewer.email)).toHaveLength(1);
    expect(sentTo(r.interviewer.email)).toHaveLength(0);
  });
});

// ---------- Status ----------

async function statusIncident(): Promise<{ id: string; component: (typeof STATUS_COMPONENTS)[number] }> {
  const component = STATUS_COMPONENTS[0];
  const id = `inc-${crypto.randomUUID()}`;
  const db = getDb();
  await db.prepare("UPDATE status_incidents SET state = 'resolved', resolved_at = 1 WHERE component = ? AND state = 'open'").run(component.id);
  await db
    .prepare(
      "INSERT INTO status_incidents (id, component, public_id, title, severity, state, is_public, started_at, last_failure_at, failures, last_error) VALUES (?, ?, ?, ?, 'down', 'open', 0, ?, ?, 3, 'timeout')",
    )
    .run(id, component.id, component.publicId, 'Test down', Date.now(), Date.now());
  return { id, component };
}

describe('Status: email de alerta de un incidente', () => {
  const A = 'rty-alerts-a@example.test';
  const B = 'rty-alerts-b@example.test';
  beforeEach(async () => {
    vi.stubEnv('ALERT_EMAIL', `${A},${B}`);
    await getDb().prepare('UPDATE status_meta SET notify_hour = 0, notify_count = 0 WHERE id = 1').run();
  });

  it('Resend sin contestar: el próximo minuto sale a los dos con la clave del primer intento, una sola vez', async () => {
    const { id, component } = await statusIncident();
    const now = Date.now();
    failFor(A, TIMEOUT);
    expect(await deliver({ kind: 'open', incidentId: id, component, severity: 'down', error: 'timeout', detail: null, startedAt: now }, now)).toBe(false);
    expect(triedTo(A)).toHaveLength(1);
    expect(triedTo(B)).toHaveLength(0);
    const key = triedTo(A)[0].idempotencyKey;
    // No salió a nadie: el lugar del tope vuelve.
    const meta = (await getDb().prepare('SELECT notify_count FROM status_meta WHERE id = 1').get()) as { notify_count: number };
    expect(Number(meta.notify_count)).toBe(0);
    mail.fail = null;
    expect(await retryStatusAlerts(now + 60_000)).toBe(1);
    expect(sentTo(A).map((m) => m.idempotencyKey)).toEqual([key]);
    expect(sentTo(B)).toHaveLength(1);
    expect(sentTo(B)[0].idempotencyKey).toBe(key!.replace(A, B));
    expect(await retryStatusAlerts(now + 120_000)).toBe(0);
    expect(mail.sent.filter((m) => m.to === A || m.to === B)).toHaveLength(2);
  });

  it('frenado por el tope de la hora: notified_at vuelve atrás (no sale un "resuelto" solo); rechazado no se reintenta', async () => {
    const { id, component } = await statusIncident();
    const now = Date.now();
    await getDb().prepare('UPDATE status_meta SET notify_hour = ?, notify_count = ? WHERE id = 1').run(Math.floor(now / 3_600_000), NOTIFY_MAX_PER_HOUR);
    expect(await deliver({ kind: 'open', incidentId: id, component, severity: 'down', error: 'x', detail: null, startedAt: now }, now)).toBe(false);
    const row = (await getDb().prepare('SELECT notified_at FROM status_incidents WHERE id = ?').get(id)) as { notified_at: number | null };
    expect(row.notified_at).toBeNull();
    expect(mail.tried).toHaveLength(0);

    await getDb().prepare('UPDATE status_meta SET notify_hour = 0, notify_count = 0 WHERE id = 1').run();
    failFor([A, B], REJECTED);
    expect(await deliver({ kind: 'open', incidentId: id, component, severity: 'down', error: 'x', detail: null, startedAt: now }, now + 1000)).toBe(false);
    mail.fail = null;
    expect(await retryStatusAlerts(now + 60_000)).toBe(0);
    expect(triedTo(A)).toHaveLength(1);
    const left = (await getDb().prepare('SELECT notify_retry FROM status_incidents WHERE id = ?').get(id)) as { notify_retry: string | null };
    expect(left.notify_retry).toBeNull();
  });

  it('si Resend ya no contestó en esta corrida, lo nuevo queda pendiente sin esperar el corte', async () => {
    const { id, component } = await statusIncident();
    const now = Date.now();
    const state = { down: true };
    expect(await deliver({ kind: 'open', incidentId: id, component, severity: 'down', error: 'x', detail: null, startedAt: now }, now, state)).toBe(false);
    expect(mail.tried).toHaveLength(0);
    expect(await retryStatusAlerts(now + 60_000)).toBe(1);
    expect(sentTo(A)).toHaveLength(1);
  });

  it('con algo pendiente, lo nuevo del incidente espera detrás y sale en orden', async () => {
    const { id, component } = await statusIncident();
    const now = Date.now();
    failFor([A, B], PROVIDER);
    await deliver({ kind: 'open', incidentId: id, component, severity: 'down', error: 'x', detail: null, startedAt: now }, now);
    mail.fail = null;
    // El "resuelto" llega mientras la apertura sigue pendiente: no sale antes que ella.
    expect(await deliver({ kind: 'resolve', incidentId: id, component, severity: 'up', error: null, detail: null, startedAt: now }, now + 30_000)).toBe(false);
    expect(mail.sent).toHaveLength(0);
    expect(await retryStatusAlerts(now + 60_000)).toBe(2);
    expect(sentTo(A).map((m) => m.subject)).toEqual([expect.stringMatching(/Down/), expect.stringMatching(/Resolved/)]);
  });
});

// ---------- Lista de espera ----------

describe('Lista de espera: aviso de que la app ya se puede usar', () => {
  it('si no sale y se puede reintentar, vuelve a quedar pendiente; rechazado no; un 409 de la misma clave cuenta como mandado', async () => {
    const tag = crypto.randomUUID().slice(0, 8);
    const retry = `rty-wl-a-${tag}@example.test`;
    const rejected = `rty-wl-b-${tag}@example.test`;
    const conflict = `rty-wl-c-${tag}@example.test`;
    const db = getDb();
    for (const [i, email] of [retry, rejected, conflict].entries()) {
      await db.prepare("INSERT INTO app_waitlist (id, app, email, locale) VALUES (?, 'crm', ?, 'en')").run(`wl_rty_${tag}_${i}`, email);
    }
    mail.fail = (to) =>
      to === retry ? PROVIDER : to === rejected ? REJECTED : to === conflict ? { ok: false, provider: 'resend', status: 409, code: 'idempotency_conflict', retryable: false } : null;
    await notifyLiveApps();
    const pending = (await db.prepare('SELECT email, notified_at FROM app_waitlist WHERE id LIKE ?').all(`wl_rty_${tag}_%`)) as Array<{ email: string; notified_at: string | null }>;
    expect(pending.find((p) => p.email === retry)?.notified_at).toBeNull();
    expect(pending.find((p) => p.email === rejected)?.notified_at).toBeTruthy();
    expect(pending.find((p) => p.email === conflict)?.notified_at).toBeTruthy();
    mail.fail = null;
    await notifyLiveApps();
    expect(sentTo(retry)).toHaveLength(1);
    expect(sentTo(retry)[0].idempotencyKey).toBe(triedTo(retry)[0].idempotencyKey);
    expect(triedTo(rejected)).toHaveLength(1);
    expect(triedTo(conflict)).toHaveLength(1);
  });
});
