/**
 * Track — avisos de fecha de vencimiento (como Linear: "due tomorrow",
 * "due today" y "overdue" en la bandeja de quien tiene asignado el issue).
 *
 * El tick horario mira los issues abiertos con fecha de vencimiento y
 * persona asignada y, según el día local de esa persona (zona de sus ajustes
 * de Track, si no la de Cal, si no UTC):
 *  - el día anterior, desde las 8, avisa "vence mañana";
 *  - el mismo día, desde las 8 (si no salió el de la víspera), "vence hoy";
 *  - desde el día siguiente y hasta una semana después, "vencido".
 * Como mucho dos avisos por fecha: uno "por vencer" y uno "vencido". Cada aviso
 * se reclama con una fila de track_issue_due_notices (clave issue, persona,
 * clase y fecha): dos corridas a la vez no lo mandan dos veces, y si la fecha
 * cambia hay avisos nuevos para la nueva.
 *
 * El aviso es un track_reminder de track_issue con meta.kind (due_tomorrow,
 * due_today, overdue): entra en Priority de la bandeja, sigue la preferencia de
 * email de la persona y va por DM de Slack en la casilla de recordatorios.
 * Server-only.
 */
import { getDb } from './db';
import { ownerSpaceSql } from './workspace';
import { trackVisibleExpr } from './track-access';
import { createNotification } from './notifications';
import { localDayIn, localHourIn, safeTimeZone } from './track-recurrence';

export const DUE_NOTICE_KINDS = ['due_tomorrow', 'due_today', 'overdue'] as const;
export type DueNoticeKind = (typeof DUE_NOTICE_KINDS)[number];

/** Hora local desde la que salen "vence mañana" y "vence hoy" (como el resumen diario). */
export const DUE_NOTICE_HOUR = 8;
/** Hasta cuántos días después del vencimiento todavía se avisa "vencido". */
export const OVERDUE_MAX_DAYS = 7;

const DAY_MS = 86_400_000;

function dayNumber(day: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const t = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(t) ? Math.round(t / DAY_MS) : null;
}

export function isDueNoticeKind(v: unknown): v is DueNoticeKind {
  return typeof v === 'string' && (DUE_NOTICE_KINDS as readonly string[]).includes(v);
}

/** Qué aviso toca para un vencimiento (YYYY-MM-DD) en un día y hora locales; null si ninguno. */
export function dueNoticeKind(dueDate: string, localDay: string, localHour: number): DueNoticeKind | null {
  const due = dayNumber(dueDate.slice(0, 10));
  const day = dayNumber(localDay);
  if (due === null || day === null) return null;
  const diff = due - day;
  if (diff < 0) return -diff <= OVERDUE_MAX_DAYS ? 'overdue' : null;
  if (localHour < DUE_NOTICE_HOUR) return null;
  if (diff === 1) return 'due_tomorrow';
  if (diff === 0) return 'due_today';
  return null;
}

/** Clave del reclamo: "por vencer" (mañana u hoy) es uno solo; "vencido" es otro. */
export function dueNoticeSlot(kind: DueNoticeKind): 'due' | 'overdue' {
  return kind === 'overdue' ? 'overdue' : 'due';
}

/** Desplaza un día YYYY-MM-DD. */
function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

interface Candidate {
  issue_id: string;
  identifier: string;
  title: string;
  due_date: string;
  user_id: string;
  project_name: string;
  timezone: string | null;
  cal_timezone: string | null;
}

/**
 * Tick horario: manda los avisos de vencimiento que toquen. Devuelve cuántos
 * salieron.
 */
export async function runDueDateNotices(opts: { now?: Date; limit?: number } = {}): Promise<number> {
  const db = getDb();
  const now = opts.now ?? new Date();
  const utcDay = now.toISOString().slice(0, 10);
  // Ventana en UTC con un día de margen para las zonas horarias.
  const from = shiftDay(utcDay, -(OVERDUE_MAX_DAYS + 1));
  // Comparación de texto sobre due_date (sin substr) para que use el índice parcial; `to` es exclusivo.
  const to = shiftDay(utcDay, 3);
  const rows = (await db
    .prepare(
      `SELECT i.id AS issue_id, i.identifier, i.title, substr(i.due_date, 1, 10) AS due_date, i.assignee_id AS user_id,
              p.name AS project_name, np.timezone, cu.timezone AS cal_timezone
       FROM track_issues_live i
       JOIN track_projects p ON p.id = i.project_id
       LEFT JOIN track_statuses s ON s.id = i.status_id
       LEFT JOIN track_notify_prefs np ON np.user_id = i.assignee_id
       LEFT JOIN calendar_users cu ON cu.user_id = i.assignee_id
       WHERE i.due_date IS NOT NULL AND i.assignee_id IS NOT NULL
         AND i.due_date >= ? AND i.due_date < ?
         AND i.archived_at IS NULL AND i.triage = 0
         AND COALESCE(np.due_notices, 1) = 1
         AND (s.category IS NULL OR s.category NOT IN ('done', 'cancelled'))
         AND (
           (p.team_id IS NULL AND ${ownerSpaceSql('p.owner_id', 'i.assignee_id')})
           OR (p.team_id IS NOT NULL AND EXISTS (
             SELECT 1 FROM team_members m WHERE m.team_id = p.team_id AND m.user_id = i.assignee_id
           ))
         )
         AND ${trackVisibleExpr('p', 'i.assignee_id')}
         AND NOT EXISTS (
           SELECT 1 FROM track_issue_due_notices d
           WHERE d.issue_id = i.id AND d.user_id = i.assignee_id AND d.due_date = substr(i.due_date, 1, 10) AND d.slot = 'overdue'
         )
       ORDER BY i.due_date ASC LIMIT ?`,
    )
    .all(from, to, Math.min(Math.max(opts.limit ?? 500, 1), 2000))) as Candidate[];
  let sent = 0;
  const nowTs = now.toISOString();
  for (const r of rows) {
    const tz = safeTimeZone(r.timezone || r.cal_timezone || 'UTC');
    const kind = dueNoticeKind(r.due_date, localDayIn(tz, now), localHourIn(tz, now));
    if (!kind) continue;
    const claimed = await db
      .prepare('INSERT OR IGNORE INTO track_issue_due_notices (issue_id, user_id, slot, due_date, kind, sent_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(r.issue_id, r.user_id, dueNoticeSlot(kind), r.due_date, kind, nowTs);
    if (!claimed.changes) continue;
    sent++;
    await createNotification({
      userId: r.user_id,
      type: 'track_reminder',
      title: kind === 'overdue' ? `Overdue: ${r.identifier}` : kind === 'due_today' ? `Due today: ${r.identifier}` : `Due tomorrow: ${r.identifier}`,
      body: r.title,
      href: `/app/track/issues/${r.issue_id}`,
      sourceType: 'track_issue',
      sourceId: r.issue_id,
      meta: { issueIdentifier: r.identifier, projectName: r.project_name, kind, dueDate: r.due_date },
    }).catch(() => undefined);
  }
  return sent;
}
