/**
 * CRM: export por mail de las vistas grandes, como en HubSpot. "Exportar la
 * vista" baja en el momento hasta EXPORT_VIEW_CAP filas; si la vista tiene
 * más, quien exporta pide el archivo completo y le llega un mail con el link
 * cuando está listo (también lo ve en CRM › Exports). Server-only.
 *
 * El archivo lo arma el mismo handler de /api/crm/export (o el de tickets o
 * el de reuniones, que tienen su export propio), corrido en segundo
 * plano como la persona que lo pidió (identidad delegada fijada a su
 * workspace, lib/mcp/identity.ts), con su idioma, su zona horaria y un tope
 * más alto (lib/crm-export-cap.ts). Así sale exactamente lo que la persona ve
 * en ese momento: su alcance, sus permisos por campo y el permiso de exportar
 * vuelven a chequearse al correr, no al pedir.
 *
 * Se corre apenas se pide (after() en la ruta) y el cron de cada minuto toma
 * lo que quedó en cola o trabado (claim por fila con locked_until). El
 * archivo se guarda cifrado (lib/private-files.ts) y se borra a los
 * EXPORT_FILE_DAYS días.
 */
import { createTranslator } from 'next-intl';
import { NextRequest } from 'next/server';
import { getDb, getUserById, type Db } from './db';
import { appSender, escapeHtml, sendEmail } from './email';
import { siteUrl } from './board-urls';
import { privateFileStore } from './private-files';
import { runAsDelegated } from './mcp/identity';
import { runWithTimeZone, isValidTimeZone } from './user-tz';
import { BACKGROUND_EXPORT_CAP, runWithExportCap } from './crm-export-cap';
import { canExportCrm } from './crm-export-access';
import { isRecordExportEntity, hasRecordViewExport } from './crm-export-records';
import { realUserId, type SessionUser } from './session';
import enMessages from '../messages/en/crm.json';
import esMessages from '../messages/es/crm.json';
import ptMessages from '../messages/pt/crm.json';

/** Días que el archivo queda para bajar. */
export const EXPORT_FILE_DAYS = 7;
/** Pedidos en cola o corriendo por persona a la vez. */
export const MAX_PENDING_PER_PERSON = 3;
/** Intentos antes de darlo por fallado (un corte del proceso a mitad de camino). */
const MAX_ATTEMPTS = 3;
/** Cuánto se reserva una corrida antes de que otra la pueda retomar. */
const LOCK_MS = 10 * 60_000;
/** Largo máximo de la query del listado (la misma que acepta /api/crm/export). */
const MAX_LIST = 20_000;

const files = privateFileStore({
  folder: 'crm-exports',
  envPrefix: 'CRM_EXPORTS',
  hkdfLabel: 'crm-export-files',
  magic: 'ZSX1',
  unavailable: () => new ExportJobError('storage_unavailable', 503),
});

export class ExportJobError extends Error {
  constructor(
    public code: 'forbidden' | 'invalid_input' | 'too_many' | 'not_found' | 'storage_unavailable',
    public status: number,
  ) {
    super(code);
  }
}

export type ExportJobStatus = 'queued' | 'running' | 'done' | 'failed' | 'expired';
export type ExportJobEntity = 'contacts' | 'companies' | 'deals' | 'tickets' | 'meetings' | 'calls' | 'leads' | `obj:${string}`;

interface JobRow {
  id: string;
  workspace_id: string;
  team_id: string | null;
  person_id: string;
  entity: string;
  format: string;
  query: string;
  locale: string;
  time_zone: string;
  status: ExportJobStatus;
  total: number | null;
  row_count: number | null;
  file_ref: string | null;
  filename: string | null;
  mime: string | null;
  size: number | null;
  error: string | null;
  attempts: number;
  locked_until: string | null;
  created_at: string;
  finished_at: string | null;
  expires_at: string | null;
}

export interface ExportJobDto {
  id: string;
  entity: string;
  format: 'csv' | 'xlsx';
  status: ExportJobStatus;
  /** Registros de la vista al correr; null mientras no corrió. */
  total: number | null;
  /** Filas del archivo (puede ser menos que total si la vista pasa BACKGROUND_EXPORT_CAP). */
  rows: number | null;
  filename: string | null;
  size: number | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  expiresAt: string | null;
}

/** El handler de /api/crm/export (se inyecta: lib no importa rutas de app/). */
export type ExportHandler = (req: NextRequest) => Promise<Response>;

/**
 * Los handlers de export que puede correr un pedido: el de /api/crm/export
 * (contactos, empresas, deals, leads y objetos propios) y los propios de
 * tickets y reuniones, que arman sus columnas aparte. Un handler solo (los
 * tests de siempre) vale para el primero.
 */
export type ExportHandlers = ExportHandler | { view: ExportHandler; tickets?: ExportHandler; meetings?: ExportHandler; calls?: ExportHandler };

/** Path de la API que arma el archivo de cada entidad. */
export function exportPathFor(entity: string): string {
  if (entity === 'tickets') return '/api/crm/tickets/export';
  if (entity === 'meetings') return '/api/crm/meetings/export';
  if (entity === 'calls') return '/api/crm/calls/export';
  return '/api/crm/export';
}

function handlerFor(entity: string, handlers: ExportHandlers): ExportHandler | null {
  if (typeof handlers === 'function') return entity === 'tickets' || entity === 'meetings' || entity === 'calls' ? null : handlers;
  if (entity === 'tickets') return handlers.tickets ?? null;
  if (entity === 'meetings') return handlers.meetings ?? null;
  if (entity === 'calls') return handlers.calls ?? null;
  return handlers.view;
}

export interface CreateExportJobInput {
  entity: unknown;
  format: unknown;
  list: unknown;
  columns?: unknown;
}

function nowDb(d = new Date()): string {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

function toDto(r: JobRow): ExportJobDto {
  return {
    id: r.id,
    entity: r.entity,
    format: r.format === 'xlsx' ? 'xlsx' : 'csv',
    status: r.status,
    total: r.total,
    rows: r.row_count,
    filename: r.filename,
    size: r.size,
    error: r.error,
    createdAt: r.created_at,
    finishedAt: r.finished_at,
    expiresAt: r.expires_at,
  };
}

function isEntity(v: unknown): v is ExportJobEntity {
  if (v === 'contacts' || v === 'companies' || v === 'deals' || v === 'tickets' || v === 'meetings' || v === 'calls') return true;
  return typeof v === 'string' && isRecordExportEntity(v) && hasRecordViewExport(v);
}

/**
 * La query de /api/crm/export para este pedido: la misma que arma "Exportar la
 * vista" en el cliente (components/crm/ExportViewButton.tsx).
 */
export function exportQuery(entity: ExportJobEntity, format: 'csv' | 'xlsx', list: string, columns: string[]): string {
  // Reuniones y llamadas: un CSV con sus columnas, solo con el estado del listado.
  if (entity === 'meetings' || entity === 'calls') return new URLSearchParams({ list }).toString();
  // Tickets: su export propio, con las columnas de la tabla en su orden.
  if (entity === 'tickets') {
    const p = new URLSearchParams({ format, list });
    if (columns.length) p.set('columns', columns.join(','));
    return p.toString();
  }
  const p = new URLSearchParams({ entity, format, list });
  if (entity === 'leads' || entity.startsWith('obj:')) return p.toString();
  if (columns.length) p.set('columns', columns.join(','));
  else p.set('layout', 'readable');
  return p.toString();
}

/** Pide el export completo de una vista. Valida lo que se puede validar sin correrlo. */
export async function createExportJob(
  user: SessionUser,
  input: CreateExportJobInput,
  env: { locale: string; timeZone: string },
  db: Db = getDb(),
): Promise<ExportJobDto> {
  if (!canExportCrm(user)) throw new ExportJobError('forbidden', 403);
  const { entity, list } = input;
  if (!isEntity(entity) || (input.format !== 'csv' && input.format !== 'xlsx')) throw new ExportJobError('invalid_input', 400);
  // Reuniones solo salen en CSV (como su descarga directa).
  const format: 'csv' | 'xlsx' = entity === 'meetings' || entity === 'calls' ? 'csv' : input.format;
  if (typeof list !== 'string' || list.length > MAX_LIST) throw new ExportJobError('invalid_input', 400);
  let columns: string[] = [];
  if (input.columns !== undefined && input.columns !== null) {
    if (!Array.isArray(input.columns) || input.columns.length > 200 || input.columns.some((c) => typeof c !== 'string' || !c || c.length > 80 || c.includes(','))) {
      throw new ExportJobError('invalid_input', 400);
    }
    columns = input.columns as string[];
  }
  const personId = realUserId(user);
  const pending = (await db
    .prepare(`SELECT COUNT(*) AS n FROM crm_export_jobs WHERE workspace_id = ? AND person_id = ? AND status IN ('queued', 'running')`)
    .get(user.id, personId)) as { n: number };
  if (Number(pending.n) >= MAX_PENDING_PER_PERSON) throw new ExportJobError('too_many', 429);
  const id = crypto.randomUUID();
  const locale = env.locale === 'es' || env.locale === 'pt' ? env.locale : 'en';
  const timeZone = isValidTimeZone(env.timeZone) ? env.timeZone : 'UTC';
  await db
    .prepare(
      `INSERT INTO crm_export_jobs (id, workspace_id, team_id, person_id, entity, format, query, locale, time_zone, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)`,
    )
    .run(id, user.id, user.workspace?.id ?? null, personId, entity, format, exportQuery(entity, format, list, columns), locale, timeZone, nowDb());
  return toDto((await db.prepare('SELECT * FROM crm_export_jobs WHERE id = ?').get(id)) as JobRow);
}

/** Los pedidos de la persona en este workspace, del más nuevo al más viejo. */
export async function listExportJobs(user: SessionUser, limit = 20, db: Db = getDb()): Promise<ExportJobDto[]> {
  const rows = (await db
    .prepare('SELECT * FROM crm_export_jobs WHERE workspace_id = ? AND person_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?')
    .all(user.id, realUserId(user), limit)) as JobRow[];
  return rows.map(toDto);
}

/** Un pedido de la persona (de nadie más, ni del mismo workspace). null si no es suyo. */
export async function getExportJob(user: SessionUser, id: string, db: Db = getDb()): Promise<ExportJobDto | null> {
  if (typeof id !== 'string' || id.length > 64) return null;
  const row = (await db.prepare('SELECT * FROM crm_export_jobs WHERE id = ? AND workspace_id = ? AND person_id = ?').get(id, user.id, realUserId(user))) as
    | JobRow
    | undefined;
  return row ? toDto(row) : null;
}

/**
 * El archivo de un pedido terminado, para quien lo pidió y si todavía puede
 * exportar. null si no es suyo, no está listo o ya venció.
 */
export async function readExportFile(
  user: SessionUser,
  id: string,
  db: Db = getDb(),
): Promise<{ data: Buffer; mime: string; filename: string } | null> {
  if (!canExportCrm(user) || typeof id !== 'string' || id.length > 64) return null;
  const row = (await db.prepare('SELECT * FROM crm_export_jobs WHERE id = ? AND workspace_id = ? AND person_id = ?').get(id, user.id, realUserId(user))) as
    | JobRow
    | undefined;
  if (!row || row.status !== 'done' || !row.file_ref || (row.expires_at && row.expires_at <= nowDb())) return null;
  const data = await files.read(row.file_ref);
  if (!data) return null;
  return { data, mime: row.mime || 'application/octet-stream', filename: row.filename || `crm-export.${row.format}` };
}

// ---------- Corrida ----------

type MailLocale = 'en' | 'es' | 'pt';
const MESSAGES = { en: enMessages, es: esMessages, pt: ptMessages } as const;
type T = (key: string, values?: Record<string, string | number>) => string;
function translator(locale: string): T {
  const l: MailLocale = locale === 'es' || locale === 'pt' ? locale : 'en';
  return createTranslator({ locale: l, messages: { crm: MESSAGES[l] } as never, namespace: 'crm' as never }) as unknown as T;
}

/** Toma el pedido si está en cola o si la corrida anterior quedó trabada. false si otro lo tiene. */
async function claim(id: string, now: Date, db: Db): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE crm_export_jobs SET status = 'running', attempts = attempts + 1, locked_until = ?
       WHERE id = ? AND attempts < ? AND (status = 'queued' OR (status = 'running' AND (locked_until IS NULL OR locked_until < ?)))`,
    )
    .run(nowDb(new Date(now.getTime() + LOCK_MS)), id, MAX_ATTEMPTS, nowDb(now));
  return res.changes > 0;
}

async function finish(id: string, patch: Partial<JobRow>, db: Db): Promise<void> {
  const cols = Object.keys(patch);
  await db
    .prepare(`UPDATE crm_export_jobs SET ${cols.map((c) => `${c} = ?`).join(', ')}, locked_until = NULL, finished_at = ? WHERE id = ?`)
    .run(...cols.map((c) => (patch as Record<string, unknown>)[c] as string | number | null), nowDb(), id);
}

function errorFor(status: number): string {
  if (status === 401 || status === 403) return 'forbidden';
  if (status === 400) return 'invalid_view';
  if (status === 404) return 'not_found';
  return 'failed';
}

/** Corre un pedido (si lo puede tomar). Devuelve el estado en que quedó, o null si no lo tomó. */
export async function runExportJob(id: string, handlers: ExportHandlers, opts: { now?: Date } = {}, db: Db = getDb()): Promise<ExportJobStatus | null> {
  const now = opts.now ?? new Date();
  if (!(await claim(id, now, db))) return null;
  const job = (await db.prepare('SELECT * FROM crm_export_jobs WHERE id = ?').get(id)) as JobRow | undefined;
  if (!job) return null;
  const person = await getUserById(job.person_id);
  if (!person) {
    await finish(id, { status: 'failed', error: 'forbidden' }, db);
    return 'failed';
  }
  const handler = handlerFor(job.entity, handlers);
  if (!handler) {
    // Sin handler para esta entidad en esta corrida: vuelve a la cola sin gastar el intento.
    await db.prepare(`UPDATE crm_export_jobs SET status = 'queued', attempts = attempts - 1, locked_until = NULL WHERE id = ?`).run(id);
    return 'queued';
  }
  const path = exportPathFor(job.entity);
  let res: Response;
  try {
    const req = new NextRequest(new URL(`${path}?${job.query}`, siteUrl()), {
      headers: { 'accept-language': job.locale, cookie: `NEXT_LOCALE=${job.locale}` },
    });
    res = await runWithTimeZone(job.time_zone, () =>
      runWithExportCap(BACKGROUND_EXPORT_CAP, () =>
        runAsDelegated({ real: { ...person, active_team_id: job.team_id }, pinnedTeamId: job.team_id, apiPath: path }, () => handler(req)),
      ),
    );
  } catch (err) {
    console.error('[crm-export-jobs] run failed', id, err instanceof Error ? err.name : 'error');
    // Otro intento en la próxima vuelta del cron, salvo que ya no queden.
    if (job.attempts >= MAX_ATTEMPTS) await finish(id, { status: 'failed', error: 'failed' }, db);
    else await db.prepare(`UPDATE crm_export_jobs SET status = 'queued', locked_until = NULL WHERE id = ?`).run(id);
    return job.attempts >= MAX_ATTEMPTS ? 'failed' : 'queued';
  }
  if (!res.ok) {
    await finish(id, { status: 'failed', error: errorFor(res.status) }, db);
    await notify(job, null, db);
    return 'failed';
  }
  const data = Buffer.from(await res.arrayBuffer());
  const filename = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `crm-export.${job.format}`;
  const mime = (res.headers.get('content-type') ?? 'application/octet-stream').split(';')[0];
  const total = Number(res.headers.get('x-export-total') ?? '');
  const count = Number(res.headers.get('x-export-count') ?? '');
  let ref: string;
  try {
    ref = await files.store(data, mime);
  } catch (err) {
    console.error('[crm-export-jobs] store failed', id, err instanceof Error ? err.name : 'error');
    await finish(id, { status: 'failed', error: 'storage_unavailable' }, db);
    await notify(job, null, db);
    return 'failed';
  }
  const expires = nowDb(new Date(now.getTime() + EXPORT_FILE_DAYS * 86_400_000));
  await finish(
    id,
    {
      status: 'done',
      file_ref: ref,
      filename,
      mime,
      size: data.length,
      total: Number.isFinite(total) ? total : null,
      row_count: Number.isFinite(count) ? count : null,
      error: null,
      expires_at: expires,
    },
    db,
  );
  await notify(job, { filename, rows: Number.isFinite(count) ? count : null, total: Number.isFinite(total) ? total : null, expires }, db);
  return 'done';
}

/** El mail a quien lo pidió: listo (con el link) o que no se pudo. */
async function notify(job: JobRow, ok: { filename: string; rows: number | null; total: number | null; expires: string } | null, db: Db): Promise<void> {
  const person = (await db.prepare('SELECT email FROM users WHERE id = ?').get(job.person_id)) as { email: string | null } | undefined;
  if (!person?.email) return;
  const t = translator(job.locale);
  const url = `${siteUrl()}/${job.locale}/app/crm/exports?job=${encodeURIComponent(job.id)}`;
  const lines = ok
    ? [
        t('exportJobs.mail.readyBody', { file: ok.filename, rows: ok.rows ?? 0 }),
        ...(ok.total !== null && ok.rows !== null && ok.total > ok.rows ? [t('exportJobs.mail.capped', { rows: ok.rows, total: ok.total })] : []),
        t('exportJobs.mail.expires', { days: EXPORT_FILE_DAYS }),
      ]
    : [t('exportJobs.mail.failedBody')];
  const cta = ok ? t('exportJobs.mail.download') : t('exportJobs.mail.open');
  const subject = ok ? t('exportJobs.mail.readySubject') : t('exportJobs.mail.failedSubject');
  await sendEmail({
    to: person.email,
    from: appSender(),
    subject,
    text: `${lines.join('\n\n')}\n\n${cta}: ${url}\n`,
    html: `${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('')}<p><a href="${escapeHtml(url)}">${escapeHtml(cta)}</a></p>`,
    idempotencyKey: `crmexport-${job.id}-${ok ? 'done' : 'failed'}`,
  }).catch(() => null);
}

/**
 * Cron: corre los pedidos en cola o trabados y borra los archivos vencidos.
 * Cada pedido se toma con un claim por fila: dos corridas no lo arman dos veces.
 */
export async function processExportJobs(
  handlers: ExportHandlers,
  opts: { now?: Date; limit?: number; budgetMs?: number } = {},
  db: Db = getDb(),
): Promise<{ ran: number; expired: number }> {
  const start = Date.now();
  const now = opts.now ?? new Date();
  const due = (await db
    .prepare(
      `SELECT id FROM crm_export_jobs
       WHERE attempts < ? AND (status = 'queued' OR (status = 'running' AND (locked_until IS NULL OR locked_until < ?)))
       ORDER BY created_at LIMIT ?`,
    )
    .all(MAX_ATTEMPTS, nowDb(now), opts.limit ?? 5)) as Array<{ id: string }>;
  let ran = 0;
  for (const { id } of due) {
    if (opts.budgetMs !== undefined && Date.now() - start > opts.budgetMs) break;
    if ((await runExportJob(id, handlers, { now }, db)) !== null) ran++;
  }
  // Trabados sin intentos que queden: fallados (y avisados).
  const stuck = (await db
    .prepare(`SELECT * FROM crm_export_jobs WHERE status IN ('queued', 'running') AND attempts >= ? AND (locked_until IS NULL OR locked_until < ?) LIMIT 20`)
    .all(MAX_ATTEMPTS, nowDb(now))) as JobRow[];
  for (const job of stuck) {
    const res = await db
      .prepare(`UPDATE crm_export_jobs SET status = 'failed', error = 'failed', locked_until = NULL, finished_at = ? WHERE id = ? AND status = ?`)
      .run(nowDb(now), job.id, job.status);
    if (res.changes > 0) await notify(job, null, db);
  }
  const old = (await db
    .prepare(`SELECT id, file_ref FROM crm_export_jobs WHERE status = 'done' AND expires_at IS NOT NULL AND expires_at <= ? LIMIT 50`)
    .all(nowDb(now))) as Array<{ id: string; file_ref: string | null }>;
  let expired = 0;
  for (const row of old) {
    if (row.file_ref && !(await files.removeOne(row.file_ref))) continue;
    await db.prepare(`UPDATE crm_export_jobs SET status = 'expired', file_ref = NULL WHERE id = ? AND status = 'done'`).run(row.id);
    expired++;
  }
  return { ran, expired };
}
