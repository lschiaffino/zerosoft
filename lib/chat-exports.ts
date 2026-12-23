/**
 * Lines e Inbox: exportaciones programadas (las reglas puras en lib/chat-exports-shared.ts). Server-only.
 *
 * - Lines: un admin elige qué (chats, tickets o tareas), cada cuánto y a qué admins del workspace. Cada persona recibe
 *   su propio CSV, armado con lo que ella ve en Lines en ese momento (lib/groups-export.ts, el mismo de la descarga).
 *   Quien dejó de ser admin, o salió del workspace, deja de recibirlo.
 * - Inbox: la persona exporta sus chats o los mensajes del período, y le llega solo a ella.
 *
 * El cron de cada minuto toma las vencidas y reclama cada una con compare-and-set sobre next_run_at (la corrida
 * siguiente queda puesta antes de armar nada): dos corridas a la vez no mandan dos veces, y un mail que falla no se
 * reintenta hasta el turno siguiente. Lo que se perdió con el cron caído sale una sola vez.
 */
import { randomUUID } from 'node:crypto';
import { createTranslator } from 'next-intl';
import { getDb } from './db';
import { appSender, emailContentKey, escapeHtml, renderBrandedHtml, sendEmail } from './email';
import { siteUrl } from './board-urls';
import { groupsViewer } from './groups-access';
import { isDeactivated, normalizeRole, type TeamRole } from './teams';
import {
  ExportInputError,
  MAX_EXPORTS,
  exportFilename,
  exportPeriodStart,
  nextExportRun,
  type ExportApp,
  type ExportFreq,
  type ExportKind,
  type ExportScheduleDto,
  type ExportScheduleInput,
  type ExportStatus,
} from './chat-exports-shared';
import type { CsvResult } from './groups-export';
import en from '@/messages/en/groups.json';
import es from '@/messages/es/groups.json';
import pt from '@/messages/pt/groups.json';

type Locale = 'en' | 'es' | 'pt';
const MESSAGES = { en, es, pt } as const;

interface Row {
  id: string;
  app: ExportApp;
  scope_id: string;
  created_by: string;
  kind: ExportKind;
  freq: ExportFreq;
  time: string;
  weekday: number;
  day_of_month: number;
  timezone: string;
  recipients: string;
  next_run_at: string | null;
  last_run_at: string | null;
  last_status: string;
  last_rows: number;
  created_at: string;
}

function parseIds(raw: string): string[] {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function toDto(r: Row): ExportScheduleDto {
  return {
    id: r.id,
    kind: r.kind,
    freq: r.freq,
    time: r.time,
    weekday: Number(r.weekday),
    dayOfMonth: Number(r.day_of_month),
    timezone: r.timezone,
    recipients: parseIds(r.recipients),
    createdBy: r.created_by,
    createdAt: r.created_at,
    nextRunAt: r.next_run_at,
    lastRunAt: r.last_run_at,
    lastStatus: (['sent', 'failed', 'no_recipients'].includes(r.last_status) ? r.last_status : '') as ExportStatus,
    lastRows: Number(r.last_rows ?? 0),
  };
}

export async function listExports(app: ExportApp, scope: string): Promise<ExportScheduleDto[]> {
  const rows = (await getDb()
    .prepare('SELECT * FROM chat_scheduled_exports WHERE app = ? AND scope_id = ? ORDER BY created_at, id')
    .all(app, scope)) as Row[];
  return rows.map(toDto);
}

async function getRow(app: ExportApp, scope: string, id: string): Promise<Row | null> {
  return ((await getDb().prepare('SELECT * FROM chat_scheduled_exports WHERE id = ? AND app = ? AND scope_id = ?').get(id, app, scope)) as Row | undefined) ?? null;
}

// ---------- quiénes pueden recibir (Lines) ----------

export interface ExportPerson {
  id: string;
  name: string;
  email: string;
}

/** El rol de la persona en el workspace `ws` (owner si es el dueño), o null si no está o la desactivaron. */
export async function roleInWorkspace(ws: string, userId: string): Promise<TeamRole | null> {
  if (userId === ws) return 'owner';
  const row = (await getDb()
    .prepare('SELECT m.team_id, m.role FROM team_members m JOIN teams t ON t.id = m.team_id WHERE t.owner_id = ? AND m.user_id = ? LIMIT 1')
    .get(ws, userId)) as { team_id: string; role: string } | undefined;
  if (!row) return null;
  if (await isDeactivated(row.team_id, userId)) return null;
  return normalizeRole(row.role);
}

/** Los admins del workspace (y el dueño) con email: a quienes una exportación de Lines puede ir. */
export async function linesExportPeople(ws: string): Promise<ExportPerson[]> {
  const db = getDb();
  const owner = (await db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(ws)) as { id: string; name: string | null; email: string | null } | undefined;
  const rows = (await db
    .prepare(
      `SELECT DISTINCT u.id, u.name, u.email FROM team_members m JOIN teams t ON t.id = m.team_id JOIN users u ON u.id = m.user_id
       WHERE t.owner_id = ? AND m.role IN ('owner', 'admin') ORDER BY COALESCE(u.name, u.email)`,
    )
    .all(ws)) as Array<{ id: string; name: string | null; email: string | null }>;
  const out: ExportPerson[] = [];
  for (const p of [...(owner ? [owner] : []), ...rows]) {
    if (!p.email || out.some((o) => o.id === p.id)) continue;
    if (p.id !== ws && (await roleInWorkspace(ws, p.id)) === null) continue;
    out.push({ id: p.id, name: p.name ?? '', email: p.email });
  }
  return out;
}

/** Las personas elegidas tienen que ser admins del workspace con email. */
async function checkRecipients(app: ExportApp, scope: string, input: ExportScheduleInput): Promise<void> {
  if (app !== 'lines') return;
  const allowed = new Set((await linesExportPeople(scope)).map((p) => p.id));
  if (input.recipients.some((id) => !allowed.has(id))) throw new ExportInputError('invalid_recipients');
}

// ---------- alta, cambios y baja ----------

export async function createExport(app: ExportApp, scope: string, actor: string, input: ExportScheduleInput, now = new Date()): Promise<ExportScheduleDto> {
  await checkRecipients(app, scope, input);
  const db = getDb();
  const count = (await db.prepare('SELECT COUNT(*) AS n FROM chat_scheduled_exports WHERE app = ? AND scope_id = ?').get(app, scope)) as { n: number };
  if (Number(count.n) >= MAX_EXPORTS) throw new ExportInputError('too_many_exports');
  const id = randomUUID();
  const at = now.toISOString();
  await db
    .prepare(
      `INSERT INTO chat_scheduled_exports (id, app, scope_id, created_by, kind, freq, time, weekday, day_of_month, timezone, recipients, next_run_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, app, scope, actor, input.kind, input.freq, input.time, input.weekday, input.dayOfMonth, input.timezone, JSON.stringify(input.recipients), nextExportRun(input, now)?.toISOString() ?? null, at, at);
  return toDto((await getRow(app, scope, id)) as Row);
}

export async function updateExport(app: ExportApp, scope: string, id: string, input: ExportScheduleInput, now = new Date()): Promise<ExportScheduleDto | null> {
  if (!(await getRow(app, scope, id))) return null;
  await checkRecipients(app, scope, input);
  await getDb()
    .prepare(
      `UPDATE chat_scheduled_exports SET kind = ?, freq = ?, time = ?, weekday = ?, day_of_month = ?, timezone = ?, recipients = ?, next_run_at = ?, updated_at = ?
       WHERE id = ? AND app = ? AND scope_id = ?`,
    )
    .run(input.kind, input.freq, input.time, input.weekday, input.dayOfMonth, input.timezone, JSON.stringify(input.recipients), nextExportRun(input, now)?.toISOString() ?? null, now.toISOString(), id, app, scope);
  return toDto((await getRow(app, scope, id)) as Row);
}

export async function deleteExport(app: ExportApp, scope: string, id: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM chat_scheduled_exports WHERE id = ? AND app = ? AND scope_id = ?').run(id, app, scope);
  return res.changes > 0;
}

// ---------- el mail ----------

function translator(locale: Locale) {
  return createTranslator({ locale, messages: MESSAGES[locale] as never, namespace: 'wa.exports' as never }) as unknown as (key: string, values?: Record<string, string | number>) => string;
}

/** El mail con el CSV adjunto: qué es, cuántas filas y dónde cambiarlo o apagarlo. */
export function buildExportEmail(app: ExportApp, kind: ExportKind, freq: ExportFreq, rows: number, locale: Locale): { subject: string; text: string; html: string } {
  const t = translator(locale);
  const appName = app === 'lines' ? 'Lines' : 'Inbox';
  const what = t(`email.what.${kind}`);
  const often = t(`email.often.${freq}`);
  const manage = `${siteUrl()}${app === 'lines' ? '/app/lines/settings?tab=exports' : '/app/inbox/settings#exports'}`;
  const intro = t('email.intro', { app: appName, what, often });
  const count = rows > 0 ? t('email.rows', { n: rows }) : t('email.empty');
  const manageText = t('email.manage', { app: appName });
  return {
    subject: t('email.subject', { app: appName, what, often }),
    text: `${intro}\n${count}\n\n${manageText}: ${manage}`,
    html: renderBrandedHtml({
      heading: t('email.heading', { app: appName, what: t(`kind.${kind}`) }),
      paragraphs: [escapeHtml(intro), escapeHtml(count)],
      eyebrow: `zerosoft · ${appName}`,
      note: `<a href="${escapeHtml(manage)}">${escapeHtml(manageText)}</a>`,
    }),
  };
}

// ---------- armar y mandar ----------

/** Lo que recibe una persona: el CSV de Lines con lo que ve, o el de su Inbox. */
async function buildCsv(row: Row, recipient: string, role: TeamRole, runAt: Date): Promise<CsvResult> {
  if (row.app === 'lines') {
    const { linesChatsCsv, linesTasksCsv, linesTicketsCsv } = await import('./groups-export');
    const viewer = await groupsViewer(row.scope_id, recipient, role);
    if (row.kind === 'tickets') return linesTicketsCsv(row.scope_id, viewer);
    if (row.kind === 'tasks') return linesTasksCsv(row.scope_id, viewer);
    return linesChatsCsv(row.scope_id, viewer);
  }
  const { inboxChatsCsv, inboxMessagesCsv } = await import('./inbox/export');
  if (row.kind === 'messages') return inboxMessagesCsv(row.scope_id, exportPeriodStart(row.freq, runAt), runAt);
  return inboxChatsCsv(row.scope_id);
}

/** A quiénes va hoy, con su rol: en Lines, los elegidos que siguen siendo admins; en Inbox, la persona. */
async function recipientsOf(row: Row): Promise<Array<{ id: string; role: TeamRole }>> {
  if (row.app === 'inbox') return [{ id: row.scope_id, role: 'owner' }];
  const out: Array<{ id: string; role: TeamRole }> = [];
  for (const id of parseIds(row.recipients)) {
    const role = await roleInWorkspace(row.scope_id, id);
    if (role === 'owner' || role === 'admin') out.push({ id, role });
  }
  return out;
}

/** Arma y manda la exportación a cada persona. Devuelve el estado de la corrida y cuántas filas llevó (el máximo). */
async function deliverExport(row: Row, runAt: Date): Promise<{ status: ExportStatus; rows: number }> {
  const people = await recipientsOf(row);
  let sent = 0;
  let failed = 0;
  let rows = 0;
  for (const p of people) {
    const user = (await getDb().prepare('SELECT email, locale FROM users WHERE id = ?').get(p.id)) as { email: string | null; locale: string | null } | undefined;
    if (!user?.email) continue;
    try {
      const out = await buildCsv(row, p.id, p.role, runAt);
      rows = Math.max(rows, out.rows);
      const locale: Locale = user.locale === 'es' || user.locale === 'pt' ? user.locale : 'en';
      const mail = buildExportEmail(row.app, row.kind, row.freq, out.rows, locale);
      const res = await sendEmail({
        to: user.email,
        from: appSender(),
        ...mail,
        attachments: [{ filename: exportFilename(row.app, row.kind, runAt), content: out.csv, contentType: 'text/csv; charset=utf-8' }],
        // Si un envío lento salió igual y se reintenta con lo mismo, Resend no lo repite.
        idempotencyKey: emailContentKey('chat-export', [row.id, p.id, runAt.toISOString()], { from: appSender(), to: user.email, ...mail }),
      });
      if (res.ok) sent++;
      else failed++;
    } catch {
      failed++;
    }
  }
  if (!sent && !failed) return { status: 'no_recipients', rows: 0 };
  return { status: failed && !sent ? 'failed' : 'sent', rows };
}

/**
 * Las exportaciones vencidas (cron de cada minuto). Cada una se reclama moviendo next_run_at a la próxima corrida con
 * compare-and-set sobre el valor leído; solo quien lo logra la arma y la manda. `limit` por corrida y tope de tiempo.
 */
export async function runDueExports(opts: { now?: Date; limit?: number; budgetMs?: number } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  const started = Date.now();
  const budget = opts.budgetMs ?? 20_000;
  const db = getDb();
  const due = (await db
    .prepare('SELECT * FROM chat_scheduled_exports WHERE next_run_at IS NOT NULL AND next_run_at <= ? ORDER BY next_run_at, id LIMIT ?')
    .all(now.toISOString(), Math.min(Math.max(opts.limit ?? 10, 1), 100))) as Row[];
  let done = 0;
  for (const row of due) {
    if (Date.now() - started > budget) break;
    const next = nextExportRun({ freq: row.freq, time: row.time, weekday: Number(row.weekday), dayOfMonth: Number(row.day_of_month), timezone: row.timezone }, now);
    const claimed = await db
      .prepare('UPDATE chat_scheduled_exports SET next_run_at = ?, last_run_at = ? WHERE id = ? AND next_run_at = ?')
      .run(next?.toISOString() ?? null, now.toISOString(), row.id, row.next_run_at);
    if (!claimed.changes) continue;
    const result = await deliverExport(row, now).catch(() => ({ status: 'failed' as ExportStatus, rows: 0 }));
    await db.prepare('UPDATE chat_scheduled_exports SET last_status = ?, last_rows = ? WHERE id = ?').run(result.status, result.rows, row.id);
    done++;
  }
  return done;
}

/** "Mandar ahora": la misma exportación fuera de turno, sin mover la próxima. Una por minuto como mucho. */
export async function sendExportNow(app: ExportApp, scope: string, id: string, now = new Date()): Promise<ExportScheduleDto | null> {
  const row = await getRow(app, scope, id);
  if (!row) return null;
  const db = getDb();
  const since = new Date(now.getTime() - 60_000).toISOString();
  const claimed = await db
    .prepare('UPDATE chat_scheduled_exports SET last_run_at = ? WHERE id = ? AND (last_run_at IS NULL OR last_run_at < ?)')
    .run(now.toISOString(), id, since);
  if (!claimed.changes) throw new ExportInputError('too_soon');
  const result = await deliverExport(row, now).catch(() => ({ status: 'failed' as ExportStatus, rows: 0 }));
  await db.prepare('UPDATE chat_scheduled_exports SET last_status = ?, last_rows = ? WHERE id = ?').run(result.status, result.rows, id);
  return toDto((await getRow(app, scope, id)) as Row);
}
