/**
 * Hiring: scorecards por etapa (criterios con nota de 1 a 4 y una
 * recomendación), evaluadores asignados y recordatorios de feedback.
 * Server-only.
 */
import { z } from 'zod';
import { getDb } from '../db';
import { appSender, emailContentKey, sendEmail, type SendEmailResult } from '../email';
import { EMAIL_THREW, emailRetryAfterFailure, emailRetryDueSql, emailRetryValue, logEmailGivenUp, parseEmailRetry, pauseAfterEmailFailure, withinEmailRetry } from '../email-retry';
import { HiringError, OVERALL, RATING_MAX, RATING_MIN, type HiringActor } from './types';
import { appBase, listStages, newId, nowIso, stageDto } from './core';
import { addEvent, notifyTeam, personHasHiring } from './events';
import { requireManageApp, requireVisibleApp } from './candidates';

export const scorecardSchema = z.object({
  stageId: z.string().min(1).max(80),
  ratings: z.record(z.string(), z.number().int().min(RATING_MIN).max(RATING_MAX)).default({}),
  overall: z.enum(OVERALL),
  notes: z.string().max(10_000).default(''),
});

/**
 * Envía el scorecard de la persona para una etapa. Un interviewer solo puede
 * puntuar la etapa que le asignaron y una sola vez (después de enviar ve los
 * de los demás, así que ya no se puede editar). Quien gestiona el puesto ve
 * todo de entrada y puede actualizar el suyo. Los criterios son los de la etapa.
 */
export async function submitScorecard(actor: HiringActor, appId: string, input: z.infer<typeof scorecardSchema>): Promise<{ id: string }> {
  const { app, access } = await requireVisibleApp(actor, appId);
  const db = getDb();
  const assigned = (await db.prepare('SELECT stage_id FROM hiring_evaluators WHERE application_id = ? AND user_id = ?').get(app.id, actor.person)) as { stage_id: string } | undefined;
  if (!assigned && !access.manage) throw new HiringError('forbidden', 403);
  // Quien no gestiona el puesto puntúa solo la etapa que le asignaron.
  if (!access.manage && assigned!.stage_id !== input.stageId) throw new HiringError('not_assigned_stage', 403);
  const stage = (await listStages(app.job_id)).map(stageDto).find((s) => s.id === input.stageId);
  if (!stage) throw new HiringError('invalid_stage');
  if (!stage.criteria.length) throw new HiringError('stage_without_scorecard');
  const valid = new Set(stage.criteria.map((c) => c.id));
  for (const k of Object.keys(input.ratings)) if (!valid.has(k)) throw new HiringError('invalid_criterion');
  const ts = nowIso();
  const existing = (await db.prepare('SELECT id FROM hiring_scorecards WHERE application_id = ? AND stage_id = ? AND user_id = ?').get(app.id, stage.id, actor.person)) as
    | { id: string }
    | undefined;
  // Enviado, queda cerrado para quien puntúa a ciegas: después de enviar ya ve los de los demás.
  if (existing && !access.manage) throw new HiringError('scorecard_locked', 409);
  const id = existing?.id ?? newId('hsc');
  if (existing) {
    await db.prepare('UPDATE hiring_scorecards SET ratings = ?, overall = ?, notes = ?, submitted_at = ? WHERE id = ?').run(JSON.stringify(input.ratings), input.overall, input.notes, ts, id);
  } else {
    await db
      .prepare('INSERT INTO hiring_scorecards (id, application_id, stage_id, user_id, ratings, overall, notes, submitted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, app.id, stage.id, actor.person, JSON.stringify(input.ratings), input.overall, input.notes, ts);
  }
  await addEvent(actor.ws, app.candidate_id, app.id, 'score', actor.person, { stage: stage.name, stageId: stage.id, overall: input.overall, updated: Boolean(existing) });
  return { id };
}

export const evaluatorsSchema = z.object({ stageId: z.string().min(1).max(80), userIds: z.array(z.string().min(1).max(80)).max(30) });

/** Asigna a mano quién evalúa (personas del equipo del puesto). */
export async function setEvaluators(actor: HiringActor, appId: string, input: z.infer<typeof evaluatorsSchema>): Promise<void> {
  const { app, candidate, job } = await requireManageApp(actor, appId);
  const db = getDb();
  const stages = (await listStages(app.job_id)).map(stageDto);
  const stage = stages.find((s) => s.id === input.stageId);
  if (!stage) throw new HiringError('invalid_stage');
  const team = new Set(((await db.prepare('SELECT user_id FROM hiring_job_members WHERE job_id = ?').all(app.job_id)) as Array<{ user_id: string }>).map((r) => r.user_id));
  for (const u of input.userIds) if (!team.has(u)) throw new HiringError('not_on_team');
  const before = new Set(((await db.prepare('SELECT user_id FROM hiring_evaluators WHERE application_id = ?').all(app.id)) as Array<{ user_id: string }>).map((r) => r.user_id));
  await db.prepare('DELETE FROM hiring_evaluators WHERE application_id = ?').run(app.id);
  const ts = nowIso();
  for (const u of new Set(input.userIds)) {
    await db.prepare('INSERT INTO hiring_evaluators (application_id, user_id, stage_id, requested_at) VALUES (?, ?, ?, ?)').run(app.id, u, stage.id, ts);
  }
  const added = input.userIds.filter((u) => !before.has(u) && u !== actor.person);
  // A quien se le quita la evaluación se le borran los avisos de esta postulación (llevan el nombre del candidato).
  for (const u of before) {
    if (!input.userIds.includes(u)) await db.prepare("DELETE FROM notifications WHERE user_id = ? AND source_type = 'hiring' AND source_id = ?").run(u, app.id);
  }
  await notifyTeam(actor.ws, added, { title: `${candidate.name} · ${stage.name}`, body: job.title, href: `/app/hiring/candidates/${candidate.id}?app=${app.id}`, sourceId: app.id });
}

export interface PendingEvaluation {
  applicationId: string;
  candidateId: string;
  candidateName: string;
  jobTitle: string;
  stageName: string;
  requestedAt: string;
}

/** Lo que me falta evaluar (inicio de Hiring). */
export async function myPendingEvaluations(actor: HiringActor): Promise<PendingEvaluation[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT e.application_id, e.requested_at, a.candidate_id, c.name AS candidate_name, j.title AS job_title, s.name AS stage_name
       FROM hiring_evaluators e JOIN hiring_applications a ON a.id = e.application_id JOIN hiring_candidates c ON c.id = a.candidate_id
       JOIN hiring_jobs j ON j.id = a.job_id JOIN hiring_stages s ON s.id = e.stage_id
       JOIN hiring_job_members m ON m.job_id = a.job_id AND m.user_id = e.user_id
       WHERE e.user_id = ? AND a.workspace_id = ? AND a.status = 'active'
         AND NOT EXISTS (SELECT 1 FROM hiring_scorecards sc WHERE sc.application_id = e.application_id AND sc.user_id = e.user_id AND sc.stage_id = e.stage_id)
       ORDER BY e.requested_at LIMIT 50`,
    )
    .all(actor.person, actor.ws)) as Array<Record<string, string>>;
  return rows.map((r) => ({
    applicationId: r.application_id,
    candidateId: r.candidate_id,
    candidateName: r.candidate_name,
    jobTitle: r.job_title,
    stageName: r.stage_name,
    requestedAt: r.requested_at,
  }));
}

const REMINDER_AFTER_MS = 24 * 3_600_000;

/**
 * Recordatorio de feedback: a quien tiene un scorecard pendiente hace más de
 * 24 h (o desde que terminó la entrevista agendada), una vez. Se reclama cada
 * fila con compare-and-set en reminded_at. El aviso no lleva datos del
 * candidato fuera de la app: el email dice cuántos faltan y linkea. Si el
 * email no sale y se puede reintentar, queda en email_retry y el próximo tick
 * manda solo el email.
 */
export async function sendFeedbackReminders(now = new Date(), limit = 100): Promise<{ reminded: number }> {
  const db = getDb();
  const cutoff = new Date(now.getTime() - REMINDER_AFTER_MS).toISOString();
  const rows = (await db
    .prepare(
      `SELECT e.application_id, e.user_id, e.stage_id, e.requested_at, a.workspace_id, a.candidate_id, c.name AS candidate_name, j.title AS job_title, u.email
       FROM hiring_evaluators e JOIN hiring_applications a ON a.id = e.application_id JOIN hiring_candidates c ON c.id = a.candidate_id
       JOIN hiring_jobs j ON j.id = a.job_id JOIN users u ON u.id = e.user_id
       WHERE e.reminded_at IS NULL AND a.status = 'active' AND e.requested_at < ?
         AND NOT EXISTS (SELECT 1 FROM hiring_interviews i WHERE i.application_id = e.application_id AND i.stage_id = e.stage_id AND i.ends_at IS NOT NULL AND i.ends_at > ?)
         AND NOT EXISTS (SELECT 1 FROM hiring_scorecards sc WHERE sc.application_id = e.application_id AND sc.user_id = e.user_id AND sc.stage_id = e.stage_id)
       LIMIT ?`,
    )
    .all(cutoff, now.toISOString(), limit)) as Array<Record<string, string>>;
  const nowIsoStr = now.toISOString();
  let emailDown = await retryFeedbackReminderEmails(now, limit);
  let reminded = 0;
  for (const r of rows) {
    const claim = await db.prepare('UPDATE hiring_evaluators SET reminded_at = ? WHERE application_id = ? AND user_id = ? AND reminded_at IS NULL').run(nowIsoStr, r.application_id, r.user_id);
    if (!claim.changes) continue;
    // Quien se fue del workspace o ya no tiene Hiring no recibe ni el aviso ni el email (queda reclamado: no se reintenta).
    if (!(await personHasHiring(r.workspace_id, r.user_id))) continue;
    const href = `/app/hiring/candidates/${r.candidate_id}?app=${r.application_id}`;
    await notifyTeam(r.workspace_id, [r.user_id], { title: `${r.candidate_name} · ${r.job_title}`, body: 'scorecard', href, sourceId: r.application_id });
    reminded++;
    const res = emailDown ? null : await sendFeedbackReminderEmail(r.email, r);
    if (res?.ok) continue;
    if (!res || res.retryable) {
      // Pendiente: el próximo tick manda solo el email (el aviso en la app ya salió).
      await db
        .prepare('UPDATE hiring_evaluators SET email_retry = ? WHERE application_id = ? AND user_id = ? AND reminded_at = ?')
        .run(emailRetryValue(emailRetryAfterFailure({ since: nowIsoStr, for: `${r.stage_id}|${r.requested_at}` }, now)), r.application_id, r.user_id, nowIsoStr);
    } else {
      logEmailGivenUp('hiring-feedback-reminder', res);
    }
    if (res && (await pauseAfterEmailFailure(res))) emailDown = true;
  }
  return { reminded };
}

/** El email del recordatorio, sin datos del candidato: la clave es de la evaluación (un reintento no se repite). */
function sendFeedbackReminderEmail(to: string, r: Record<string, string>): Promise<SendEmailResult> {
  const href = `/app/hiring/candidates/${r.candidate_id}?app=${r.application_id}`;
  const mail = { subject: 'A scorecard is waiting for your feedback', text: `You have a scorecard to submit in Hiring.\n\nOpen it: ${appBase()}/en${href}` };
  return sendEmail({
    to,
    from: appSender(),
    ...mail,
    idempotencyKey: emailContentKey('hiring-feedback-reminder', [r.application_id, r.user_id, r.stage_id, r.requested_at], { from: appSender(), to, ...mail }),
  }).catch(() => EMAIL_THREW);
}

/**
 * Los emails de recordatorios que quedaron pendientes: solo el email, si la persona sigue con Hiring y el scorecard
 * sigue pendiente. Devuelve true si Resend sigue sin contestar (los nuevos de esta corrida esperan al próximo tick).
 */
async function retryFeedbackReminderEmails(now: Date, limit: number): Promise<boolean> {
  const db = getDb();
  const rows = (await db
    .prepare(
      `SELECT e.application_id, e.user_id, e.stage_id, e.requested_at, e.reminded_at, e.email_retry, a.workspace_id, a.candidate_id, a.status, u.email,
         EXISTS (SELECT 1 FROM hiring_scorecards sc WHERE sc.application_id = e.application_id AND sc.user_id = e.user_id AND sc.stage_id = e.stage_id) AS done
       FROM hiring_evaluators e JOIN hiring_applications a ON a.id = e.application_id JOIN users u ON u.id = e.user_id
       WHERE e.email_retry IS NOT NULL AND ${emailRetryDueSql('e.email_retry')} LIMIT ?`,
    )
    .all(now.toISOString(), limit)) as Array<Record<string, string>>;
  for (const r of rows) {
    const claim = await db
      .prepare('UPDATE hiring_evaluators SET email_retry = NULL WHERE application_id = ? AND user_id = ? AND email_retry = ?')
      .run(r.application_id, r.user_id, r.email_retry);
    if (!claim.changes) continue;
    const pending = parseEmailRetry(r.email_retry);
    // Ya no se manda: pasó un día, cambió la etapa, la postulación se cerró o el scorecard ya está.
    if (!pending || !withinEmailRetry(pending.since, now) || pending.for !== `${r.stage_id}|${r.requested_at}` || r.reminded_at !== pending.since || r.status !== 'active' || Number(r.done) || !r.email) continue;
    if (!(await personHasHiring(r.workspace_id, r.user_id))) continue;
    const res = await sendFeedbackReminderEmail(r.email, r);
    if (res.ok) continue;
    if (res.retryable) {
      await db
        .prepare('UPDATE hiring_evaluators SET email_retry = ? WHERE application_id = ? AND user_id = ? AND email_retry IS NULL AND stage_id = ?')
        .run(emailRetryValue(emailRetryAfterFailure(pending, now)), r.application_id, r.user_id, r.stage_id);
    } else {
      logEmailGivenUp('hiring-feedback-reminder', res);
    }
    if (await pauseAfterEmailFailure(res)) return true;
  }
  return false;
}
