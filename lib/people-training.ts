/**
 * People: capacitaciones (la pestaña Training de BambooHR). HR define los
 * cursos en Ajustes › Capacitaciones: categoría, si son obligatorios para
 * todos (con plazo en días desde el ingreso), cada cuántos meses se renuevan,
 * un link y si la persona puede registrar el suyo. En la ficha se registra
 * cada vez que alguien completa uno (fecha, horas, instructor, notas) y se ve
 * el estado: hecho, por vencer o vencido. Reportes junta lo pendiente de todos.
 *
 * Quién: ven HR, la persona y su cadena de managers (canSeeTraining).
 * Registra HR, o la persona si el curso lo permite. Borra un registro HR, o
 * quien lo cargó. Server-only, salvo las funciones puras de arriba.
 */
import { getDb } from './db';
import { isManagerOf, isSelf, type PeopleViewer } from './people-access';
import { addDays } from './people-time';
import { getEmployeeRow, newId, nowIso, PeopleError, requireHr, today, type PeopleCtx } from './people';

const db = () => getDb();

/** Días antes del vencimiento en que un curso pasa a "por vencer". */
export const DUE_SOON_DAYS = 30;
export const TRAINING_NOTES_MAX = 2000;

export interface TrainingType {
  id: string;
  name: string;
  category: string;
  required: boolean;
  /** Meses entre renovaciones; null = una sola vez. */
  renewMonths: number | null;
  /** Obligatorios: días desde el ingreso para completarlo la primera vez; null = desde el primer día. */
  dueDays: number | null;
  url: string;
  selfComplete: boolean;
}

export interface TrainingRecord {
  id: string;
  typeId: string;
  completedOn: string;
  hours: number | null;
  instructor: string;
  notes: string;
  createdByName: string;
  canDelete: boolean;
}

/** done: al día. due: pendiente o por vencer. overdue: vencido o fuera de plazo. */
export type TrainingStatus = 'done' | 'due' | 'overdue';

export interface TrainingState {
  type: TrainingType;
  status: TrainingStatus;
  lastCompleted: string | null;
  /** Próxima fecha límite (la primera vez o la renovación); null si no tiene. */
  dueOn: string | null;
  canRecord: boolean;
}

// ---------- Reglas puras ----------

export function canSeeTraining(viewer: PeopleViewer, employeeId: string): boolean {
  return viewer.hr || isSelf(viewer, employeeId) || isManagerOf(viewer, employeeId);
}

export function canRecordTraining(viewer: PeopleViewer, employeeId: string, type: Pick<TrainingType, 'selfComplete'>): boolean {
  return viewer.hr || (type.selfComplete && isSelf(viewer, employeeId));
}

export function canDeleteTrainingRecord(viewer: PeopleViewer, record: { employeeId: string; createdBy: string }): boolean {
  if (viewer.hr) return true;
  return isSelf(viewer, record.employeeId) && record.createdBy === viewer.personId;
}

/** Suma meses a una fecha YYYY-MM-DD; el 31 de enero + 1 mes es el último día de febrero. */
export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ny, nm, Math.min(d, last))).toISOString().slice(0, 10);
}

/**
 * Estado de un curso para una persona. Sin registros: si es obligatorio vence
 * a los `dueDays` del ingreso (sin fecha de ingreso, queda pendiente sin
 * fecha); si no, no corresponde (null). Con registros: el último manda; si se
 * renueva, vence a los `renewMonths` meses.
 */
export function trainingState(
  type: Pick<TrainingType, 'required' | 'renewMonths' | 'dueDays'>,
  completions: string[],
  startDate: string | null,
  asOf: string,
): { status: TrainingStatus; lastCompleted: string | null; dueOn: string | null } | null {
  const last = completions.length ? completions.reduce((a, b) => (b > a ? b : a)) : null;
  let dueOn: string | null;
  if (last) {
    if (!type.renewMonths) return { status: 'done', lastCompleted: last, dueOn: null };
    dueOn = addMonths(last, type.renewMonths);
  } else {
    if (!type.required) return null;
    dueOn = startDate ? addDays(startDate, type.dueDays ?? 0) : null;
  }
  const status: TrainingStatus = dueOn && dueOn < asOf ? 'overdue' : !last || (dueOn && dueOn <= addDays(asOf, DUE_SOON_DAYS)) ? 'due' : 'done';
  return { status, lastCompleted: last, dueOn };
}

// ---------- Cursos (Ajustes) ----------

interface TypeRow {
  id: string;
  name: string;
  category: string;
  required: number;
  renew_months: number | null;
  due_days: number | null;
  url: string;
  self_complete: number;
}

function toType(r: TypeRow): TrainingType {
  return {
    id: r.id,
    name: r.name,
    category: r.category || '',
    required: Number(r.required) === 1,
    renewMonths: r.renew_months == null ? null : Number(r.renew_months),
    dueDays: r.due_days == null ? null : Number(r.due_days),
    url: r.url || '',
    selfComplete: Number(r.self_complete) === 1,
  };
}

function intOrNull(v: unknown, min: number, max: number): number | null {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new PeopleError('invalid_number');
  return n;
}

function cleanUrl(v: unknown): string {
  const s = String(v ?? '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('protocol');
    if (s.length > 500) throw new Error('long');
    return u.toString();
  } catch {
    throw new PeopleError('invalid_url');
  }
}

function typeInput(input: Record<string, unknown>, base?: TrainingType) {
  const name = input.name !== undefined ? String(input.name).trim().slice(0, 80) : base?.name ?? '';
  if (!name) throw new PeopleError('training_name_required');
  const required = input.required !== undefined ? input.required === true : base?.required ?? false;
  return {
    name,
    category: input.category !== undefined ? String(input.category ?? '').trim().slice(0, 60) : base?.category ?? '',
    required,
    renewMonths: input.renewMonths !== undefined ? intOrNull(input.renewMonths, 1, 120) : base?.renewMonths ?? null,
    // El plazo desde el ingreso solo tiene sentido si es obligatorio.
    dueDays: required ? (input.dueDays !== undefined ? intOrNull(input.dueDays, 0, 730) : base?.dueDays ?? null) : null,
    url: input.url !== undefined ? cleanUrl(input.url) : base?.url ?? '',
    selfComplete: input.selfComplete !== undefined ? input.selfComplete === true : base?.selfComplete ?? false,
  };
}

export async function listTrainingTypes(ws: string): Promise<TrainingType[]> {
  const rows = (await db().prepare('SELECT * FROM people_training_types WHERE workspace_id = ? ORDER BY category COLLATE NOCASE, name COLLATE NOCASE').all(ws)) as unknown as TypeRow[];
  return rows.map(toType);
}

async function typeRow(ws: string, id: string): Promise<TrainingType | null> {
  const r = (await db().prepare('SELECT * FROM people_training_types WHERE id = ? AND workspace_id = ?').get(id, ws)) as unknown as TypeRow | undefined;
  return r ? toType(r) : null;
}

export async function createTrainingType(ctx: PeopleCtx, input: Record<string, unknown>): Promise<TrainingType> {
  requireHr(ctx);
  const v = typeInput(input);
  const id = newId('trn');
  const now = nowIso();
  await db()
    .prepare('INSERT INTO people_training_types (id, workspace_id, name, category, required, renew_months, due_days, url, self_complete, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, ctx.ws, v.name, v.category, v.required ? 1 : 0, v.renewMonths, v.dueDays, v.url, v.selfComplete ? 1 : 0, now, now);
  return (await typeRow(ctx.ws, id))!;
}

export async function updateTrainingType(ctx: PeopleCtx, id: string, input: Record<string, unknown>): Promise<TrainingType> {
  requireHr(ctx);
  const base = await typeRow(ctx.ws, id);
  if (!base) throw new PeopleError('not_found', 404);
  const v = typeInput(input, base);
  await db()
    .prepare('UPDATE people_training_types SET name = ?, category = ?, required = ?, renew_months = ?, due_days = ?, url = ?, self_complete = ?, updated_at = ? WHERE id = ? AND workspace_id = ?')
    .run(v.name, v.category, v.required ? 1 : 0, v.renewMonths, v.dueDays, v.url, v.selfComplete ? 1 : 0, nowIso(), id, ctx.ws);
  return (await typeRow(ctx.ws, id))!;
}

/** Borra el curso y lo que se registró de él. */
export async function deleteTrainingType(ctx: PeopleCtx, id: string): Promise<void> {
  requireHr(ctx);
  if (!(await typeRow(ctx.ws, id))) throw new PeopleError('not_found', 404);
  await db().prepare('DELETE FROM people_training_records WHERE type_id = ? AND workspace_id = ?').run(id, ctx.ws);
  await db().prepare('DELETE FROM people_training_types WHERE id = ? AND workspace_id = ?').run(id, ctx.ws);
}

// ---------- La ficha ----------

interface RecordRow {
  id: string;
  employee_id: string;
  type_id: string;
  completed_on: string;
  hours: number | null;
  instructor: string;
  notes: string;
  created_by: string;
  created_by_name: string | null;
}

const RECORD_SELECT = `SELECT r.*, COALESCE(NULLIF(e.name, ''), NULLIF(u.name, ''), u.email) AS created_by_name
  FROM people_training_records r
  LEFT JOIN users u ON u.id = r.created_by
  LEFT JOIN people_employees e ON e.workspace_id = r.workspace_id AND e.user_id = r.created_by`;

function toRecord(ctx: PeopleCtx, r: RecordRow): TrainingRecord {
  return {
    id: r.id,
    typeId: r.type_id,
    completedOn: r.completed_on,
    hours: r.hours == null ? null : Number(r.hours),
    instructor: r.instructor || '',
    notes: r.notes || '',
    createdByName: r.created_by_name || '',
    canDelete: canDeleteTrainingRecord(ctx.viewer, { employeeId: r.employee_id, createdBy: r.created_by }),
  };
}

async function visibleEmployee(ctx: PeopleCtx, employeeId: string) {
  const emp = await getEmployeeRow(ctx.ws, employeeId);
  // Quien no puede verlas recibe lo mismo que si la ficha no existiera.
  if (!emp || !canSeeTraining(ctx.viewer, employeeId)) throw new PeopleError('not_found', 404);
  return emp;
}

export interface EmployeeTraining {
  trainings: TrainingState[];
  records: TrainingRecord[];
  /** Cursos que quien mira puede registrar para esta persona (también los opcionales sin registros). */
  recordable: Array<Pick<TrainingType, 'id' | 'name'>>;
}

export async function employeeTraining(ctx: PeopleCtx, employeeId: string, asOf = today()): Promise<EmployeeTraining> {
  const emp = await visibleEmployee(ctx, employeeId);
  const [types, rows] = await Promise.all([
    listTrainingTypes(ctx.ws),
    db().prepare(`${RECORD_SELECT} WHERE r.workspace_id = ? AND r.employee_id = ? ORDER BY r.completed_on DESC, r.created_at DESC`).all(ctx.ws, employeeId) as Promise<unknown> as Promise<RecordRow[]>,
  ]);
  const byType = new Map<string, string[]>();
  for (const r of rows) byType.set(r.type_id, [...(byType.get(r.type_id) ?? []), r.completed_on]);
  // Quien ya se fue no debe cursos nuevos: solo se muestra lo que hizo.
  const gone = emp.status === 'terminated';
  const trainings: TrainingState[] = [];
  for (const type of types) {
    const done = byType.get(type.id) ?? [];
    const s = trainingState(gone ? { ...type, required: false, renewMonths: null } : type, done, emp.start_date, asOf);
    if (s) trainings.push({ type, ...s, canRecord: canRecordTraining(ctx.viewer, employeeId, type) });
  }
  const rank: Record<TrainingStatus, number> = { overdue: 0, due: 1, done: 2 };
  trainings.sort((a, b) => rank[a.status] - rank[b.status] || (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || a.type.name.localeCompare(b.type.name));
  return {
    trainings,
    records: rows.map((r) => toRecord(ctx, r)),
    recordable: gone && !ctx.viewer.hr ? [] : types.filter((t) => canRecordTraining(ctx.viewer, employeeId, t)).map((t) => ({ id: t.id, name: t.name })),
  };
}

function numOrNull(v: unknown, max: number): number | null {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new PeopleError('invalid_number');
  return Math.round(n * 100) / 100;
}

export async function recordTraining(ctx: PeopleCtx, employeeId: string, input: Record<string, unknown>, asOf = today()): Promise<TrainingRecord> {
  await visibleEmployee(ctx, employeeId);
  const type = await typeRow(ctx.ws, String(input.typeId ?? ''));
  if (!type) throw new PeopleError('invalid_training');
  if (!canRecordTraining(ctx.viewer, employeeId, type)) throw new PeopleError('forbidden', 403);
  const completedOn = String(input.completedOn ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(completedOn) || Number.isNaN(Date.parse(`${completedOn}T00:00:00Z`)) || new Date(`${completedOn}T00:00:00Z`).toISOString().slice(0, 10) !== completedOn) throw new PeopleError('invalid_date');
  // Un día de margen: quien está adelante de UTC ya puede estar en su mañana.
  if (completedOn > addDays(asOf, 1)) throw new PeopleError('training_future');
  const notes = String(input.notes ?? '').trim();
  if (notes.length > TRAINING_NOTES_MAX) throw new PeopleError('note_too_long');
  const id = newId('trr');
  await db()
    .prepare('INSERT INTO people_training_records (id, workspace_id, employee_id, type_id, completed_on, hours, instructor, notes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, ctx.ws, employeeId, type.id, completedOn, numOrNull(input.hours, 10000), String(input.instructor ?? '').trim().slice(0, 120), notes, ctx.personId, nowIso());
  const r = (await db().prepare(`${RECORD_SELECT} WHERE r.id = ?`).get(id)) as unknown as RecordRow;
  return toRecord(ctx, r);
}

export async function deleteTrainingRecord(ctx: PeopleCtx, id: string): Promise<void> {
  const r = (await db().prepare('SELECT employee_id, created_by FROM people_training_records WHERE id = ? AND workspace_id = ?').get(id, ctx.ws)) as { employee_id: string; created_by: string } | undefined;
  if (!r || !canSeeTraining(ctx.viewer, r.employee_id)) throw new PeopleError('not_found', 404);
  if (!canDeleteTrainingRecord(ctx.viewer, { employeeId: r.employee_id, createdBy: r.created_by })) throw new PeopleError('forbidden', 403);
  await db().prepare('DELETE FROM people_training_records WHERE id = ? AND workspace_id = ?').run(id, ctx.ws);
}

// ---------- Reporte (HR) ----------

export interface TrainingReportRow {
  employeeId: string;
  name: string;
  typeId: string;
  training: string;
  status: Exclude<TrainingStatus, 'done'>;
  dueOn: string | null;
  lastCompleted: string | null;
}

export const TRAINING_REPORT_MAX = 500;

/** Lo pendiente y lo vencido de todas las personas activas, lo vencido primero. */
export async function trainingReport(ctx: PeopleCtx, asOf = today()): Promise<{ rows: TrainingReportRow[]; overdue: number; due: number; types: number }> {
  requireHr(ctx);
  const types = await listTrainingTypes(ctx.ws);
  if (!types.length) return { rows: [], overdue: 0, due: 0, types: 0 };
  const [people, recs] = await Promise.all([
    db().prepare("SELECT id, name, start_date FROM people_employees WHERE workspace_id = ? AND status != 'terminated'").all(ctx.ws) as Promise<unknown> as Promise<Array<{ id: string; name: string; start_date: string | null }>>,
    db().prepare('SELECT employee_id, type_id, MAX(completed_on) AS last FROM people_training_records WHERE workspace_id = ? GROUP BY employee_id, type_id').all(ctx.ws) as Promise<unknown> as Promise<Array<{ employee_id: string; type_id: string; last: string }>>,
  ]);
  const last = new Map(recs.map((r) => [`${r.employee_id}:${r.type_id}`, r.last]));
  const rows: TrainingReportRow[] = [];
  for (const p of people) {
    for (const type of types) {
      const l = last.get(`${p.id}:${type.id}`);
      const s = trainingState(type, l ? [l] : [], p.start_date, asOf);
      if (!s || s.status === 'done') continue;
      rows.push({ employeeId: p.id, name: p.name, typeId: type.id, training: type.name, status: s.status, dueOn: s.dueOn, lastCompleted: s.lastCompleted });
    }
  }
  rows.sort((a, b) => (a.status === b.status ? 0 : a.status === 'overdue' ? -1 : 1) || (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || a.name.localeCompare(b.name));
  return { rows: rows.slice(0, TRAINING_REPORT_MAX), overdue: rows.filter((r) => r.status === 'overdue').length, due: rows.filter((r) => r.status === 'due').length, types: types.length };
}
