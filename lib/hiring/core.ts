/**
 * Hiring: ajustes de la página de empleos, puestos, etapas, equipo de
 * contratación y las reglas de acceso contra la base. Server-only.
 *
 * Privacidad: los datos de un candidato solo los ve quien está en el equipo
 * de contratación de un puesto al que se postuló (recruiter o hiring manager;
 * el interviewer, solo si le asignaron evaluarlo) y los admins. Toda lectura
 * de candidatos pasa por visibleAppsSql / appAccess.
 */
import { randomBytes } from 'crypto';
import { getDb } from '../db';
import { seedLocale } from '../seed-locale';
import { listOwnerSpacePeople } from '../workspace';
import { getWorkspace } from '../workspace';
import {
  HiringError,
  MAX_CRITERIA,
  MAX_QUESTIONS,
  MAX_STAGES,
  STAGE_KINDS,
  TEAM_ROLES,
  MAX_CANDIDATE_FIELDS,
  MAX_REJECT_REASON,
  MAX_REJECT_REASONS,
  oneLine,
  candidateFieldSchema,
  canManageJob,
  canSeeApplication,
  canSeeJob,
  canSeeJobSalary,
  criterionSchema,
  defaultStages,
  questionSchema,
  slugify,
  type CandidateField,
  type Criterion,
  type HiringActor,
  type JobStatus,
  type Question,
  type StageKind,
  type TeamRole,
} from './types';
import { z } from 'zod';
import { jobTemplate } from './builtin';

export const nowIso = () => new Date().toISOString();
export const newId = (prefix: string) => `${prefix}_${randomBytes(12).toString('base64url')}`;

export function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

// ---------- Ajustes ----------

export interface SettingsRow {
  workspace_id: string;
  handle: string;
  company: string;
  intro: string;
  color: string | null;
  locale: string;
  published: number;
  retention_months: number;
  consent_text: string;
  auto_ack: number;
  members_create_jobs: number;
  job_approvers: string;
  candidate_fields: string;
  offer_approvers: string;
  /** JSON con los motivos de rechazo propios; NULL = los de fábrica. */
  reject_reasons: string | null;
  require_reject_reason: number;
  created_at: string;
  updated_at: string;
}

export const RESERVED_CAREERS_HANDLES = new Set(['api', 'app', 'admin', 'new', 'careers', 'jobs', 'www', 'uploads', 'sitemap', 'robots', 'static', 'assets', 'zerosoft', 'offer', 'privacy']);
const HANDLE_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;

export async function getSettings(ws: string): Promise<SettingsRow | null> {
  return ((await getDb().prepare('SELECT * FROM hiring_settings WHERE workspace_id = ?').get(ws)) as SettingsRow | undefined) ?? null;
}

/** Ajustes del workspace (los crea la primera vez con el nombre del workspace como handle). */
export async function ensureSettings(ws: string, requested?: string): Promise<SettingsRow> {
  const existing = await getSettings(ws);
  if (existing) return existing;
  // En el idioma de quien abre Hiring por primera vez: de ahí salen las etapas y plantillas por defecto.
  const locale = requested ?? (await seedLocale());
  const db = getDb();
  const team = await getWorkspace(ws).catch(() => null);
  const user = (await db.prepare('SELECT name, handle FROM users WHERE id = ?').get(ws)) as { name: string | null; handle: string | null } | undefined;
  const company = (team?.name || user?.name || 'Company').slice(0, 80);
  let root = slugify(user?.handle || company).slice(0, 30);
  if (root.length < 2) root = 'jobs';
  if (RESERVED_CAREERS_HANDLES.has(root)) root = `${root}-jobs`;
  let handle = root;
  for (let i = 2; await db.prepare('SELECT 1 FROM hiring_settings WHERE handle = ?').get(handle); i++) handle = `${root}-${i}`;
  const ts = nowIso();
  await db
    .prepare(
      `INSERT OR IGNORE INTO hiring_settings (workspace_id, handle, company, intro, color, locale, published, retention_months, consent_text, auto_ack, created_at, updated_at)
       VALUES (?, ?, ?, '', NULL, ?, 0, 12, '', 1, ?, ?)`,
    )
    .run(ws, handle, company, ['en', 'es', 'pt'].includes(locale) ? locale : 'en', ts, ts);
  return (await getSettings(ws))!;
}

export const settingsSchema = z.object({
  handle: z.string().trim().toLowerCase().optional(),
  company: z.string().trim().min(1).max(80).optional(),
  intro: z.string().trim().max(2000).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  locale: z.enum(['en', 'es', 'pt']).optional(),
  published: z.boolean().optional(),
  retentionMonths: z.number().int().min(0).max(120).optional(),
  consentText: z.string().trim().max(1000).optional(),
  autoAck: z.boolean().optional(),
  membersCreateJobs: z.boolean().optional(),
  jobApprovers: z.array(z.string().min(1).max(80)).max(6).optional(),
  offerApprovers: z.array(z.string().min(1).max(80)).max(6).optional(),
  candidateFields: z.array(candidateFieldSchema).max(MAX_CANDIDATE_FIELDS).optional(),
  /** null vuelve a los motivos de fábrica. */
  rejectReasons: z.array(z.string().transform(oneLine).pipe(z.string().min(1).max(MAX_REJECT_REASON))).max(MAX_REJECT_REASONS).nullable().optional(),
  requireRejectReason: z.boolean().optional(),
});

/** Motivos sin repetir (sin distinguir mayúsculas), en el orden en que se cargaron. */
export function cleanRejectReasons(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of list) {
    const key = r.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

function checkFields(fields: CandidateField[]): CandidateField[] {
  const ids = new Set<string>();
  for (const f of fields) {
    if (ids.has(f.id)) throw new HiringError('duplicate_field');
    ids.add(f.id);
    if (f.type === 'select' && !f.options.length) throw new HiringError('question_options');
  }
  return fields;
}

async function checkApprovers(ws: string, ids: string[]): Promise<string[]> {
  const people = new Set((await listOwnerSpacePeople(ws, { app: 'hiring' })).map((p) => p.id));
  const out = [...new Set(ids)];
  if (out.some((id) => !people.has(id))) throw new HiringError('invalid_member');
  return out;
}

export async function updateSettings(actor: HiringActor, input: z.infer<typeof settingsSchema>): Promise<SettingsRow> {
  if (!actor.admin) throw new HiringError('forbidden', 403);
  const cur = await ensureSettings(actor.ws);
  const db = getDb();
  if (input.jobApprovers) {
    const cleaned = JSON.stringify(await checkApprovers(actor.ws, input.jobApprovers));
    if (cleaned !== cur.job_approvers) {
      // Lo aprobado o pendiente era con la cadena anterior: lo publicado sigue, lo demás vuelve a pedir aprobación.
      await db.prepare("UPDATE hiring_jobs SET approval_status = 'none' WHERE workspace_id = ? AND approval_status IN ('approved', 'pending', 'rejected', 'stale')").run(actor.ws);
      await db.prepare("DELETE FROM hiring_approvals WHERE workspace_id = ? AND subject_type = 'job'").run(actor.ws);
    }
  }
  if (input.handle !== undefined && input.handle !== cur.handle) {
    if (!HANDLE_RE.test(input.handle) || RESERVED_CAREERS_HANDLES.has(input.handle)) throw new HiringError('invalid_handle');
    if (await db.prepare('SELECT 1 FROM hiring_settings WHERE handle = ? AND workspace_id != ?').get(input.handle, actor.ws)) throw new HiringError('handle_taken', 409);
  }
  await db
    .prepare(
      `UPDATE hiring_settings SET handle = ?, company = ?, intro = ?, color = ?, locale = ?, published = ?, retention_months = ?, consent_text = ?, auto_ack = ?, members_create_jobs = ?, job_approvers = ?, offer_approvers = ?, candidate_fields = ?, reject_reasons = ?, require_reject_reason = ?, updated_at = ? WHERE workspace_id = ?`,
    )
    .run(
      input.handle ?? cur.handle,
      input.company ?? cur.company,
      input.intro ?? cur.intro,
      input.color === undefined ? cur.color : input.color,
      input.locale ?? cur.locale,
      input.published === undefined ? cur.published : input.published ? 1 : 0,
      input.retentionMonths ?? cur.retention_months,
      input.consentText ?? cur.consent_text,
      input.autoAck === undefined ? cur.auto_ack : input.autoAck ? 1 : 0,
      input.membersCreateJobs === undefined ? cur.members_create_jobs : input.membersCreateJobs ? 1 : 0,
      input.jobApprovers ? JSON.stringify(await checkApprovers(actor.ws, input.jobApprovers)) : cur.job_approvers,
      input.offerApprovers ? JSON.stringify(await checkApprovers(actor.ws, input.offerApprovers)) : cur.offer_approvers,
      input.candidateFields ? JSON.stringify(checkFields(input.candidateFields)) : cur.candidate_fields,
      input.rejectReasons === undefined ? cur.reject_reasons : input.rejectReasons === null ? null : JSON.stringify(cleanRejectReasons(input.rejectReasons)),
      input.requireRejectReason === undefined ? (cur.require_reject_reason ?? 0) : input.requireRejectReason ? 1 : 0,
      nowIso(),
      actor.ws,
    );
  return (await getSettings(actor.ws))!;
}

export function settingsDto(s: SettingsRow) {
  return {
    handle: s.handle,
    company: s.company,
    intro: s.intro,
    color: s.color,
    locale: s.locale,
    published: s.published === 1,
    retentionMonths: s.retention_months,
    consentText: s.consent_text,
    autoAck: s.auto_ack === 1,
    membersCreateJobs: s.members_create_jobs === 1,
    jobApprovers: parseJson<string[]>(s.job_approvers, []),
    offerApprovers: parseJson<string[]>(s.offer_approvers, []),
    candidateFields: parseJson<CandidateField[]>(s.candidate_fields, []),
    /** null: los motivos de fábrica (REJECT_REASONS, en el idioma del equipo). */
    rejectReasons: s.reject_reasons == null ? null : parseJson<string[]>(s.reject_reasons, []),
    requireRejectReason: Number(s.require_reject_reason ?? 0) === 1,
  };
}
export type SettingsDto = ReturnType<typeof settingsDto>;

/** Quien no administra no recibe aprobadores ni campos propios: los nombres de los protegidos no son para todos. */
export function settingsDtoFor(s: SettingsRow, admin: boolean): SettingsDto {
  const dto = settingsDto(s);
  return admin ? dto : { ...dto, jobApprovers: [], offerApprovers: [], candidateFields: [] };
}

export function appBase(): string {
  return (process.env.NEXTAUTH_URL ?? 'https://zerosoft.ai').replace(/\/$/, '');
}

// ---------- Acceso ----------

export async function jobRole(jobId: string, person: string): Promise<TeamRole | null> {
  const row = (await getDb().prepare('SELECT role FROM hiring_job_members WHERE job_id = ? AND user_id = ?').get(jobId, person)) as { role: TeamRole } | undefined;
  return row?.role ?? null;
}

export interface AppAccess {
  jobRole: TeamRole | null;
  assigned: boolean;
  visible: boolean;
  manage: boolean;
}

export async function appAccess(actor: HiringActor, app: { id: string; job_id: string }): Promise<AppAccess> {
  const role = await jobRole(app.job_id, actor.person);
  const assigned = role === 'interviewer' ? Boolean(await getDb().prepare('SELECT 1 FROM hiring_evaluators WHERE application_id = ? AND user_id = ?').get(app.id, actor.person)) : false;
  return {
    jobRole: role,
    assigned,
    visible: canSeeApplication({ admin: actor.admin, jobRole: role, assigned }),
    manage: canManageJob({ admin: actor.admin, jobRole: role }),
  };
}

/**
 * Predicado SQL de postulaciones visibles (alias `a`). Admins: todo el
 * workspace. Resto: las de sus puestos como recruiter o hiring manager y las
 * que le asignaron evaluar.
 */
export function visibleAppsSql(actor: HiringActor, alias = 'a'): { sql: string; args: string[] } {
  if (actor.admin) return { sql: `${alias}.workspace_id = ?`, args: [actor.ws] };
  return {
    sql: `${alias}.workspace_id = ? AND (EXISTS (SELECT 1 FROM hiring_job_members m WHERE m.job_id = ${alias}.job_id AND m.user_id = ? AND m.role IN ('recruiter','hiring_manager'))
      OR EXISTS (SELECT 1 FROM hiring_evaluators e JOIN hiring_job_members mi ON mi.job_id = ${alias}.job_id AND mi.user_id = e.user_id WHERE e.application_id = ${alias}.id AND e.user_id = ?))`,
    args: [actor.ws, actor.person, actor.person],
  };
}

// ---------- Puestos ----------

export interface JobRow {
  id: string;
  workspace_id: string;
  slug: string;
  title: string;
  department: string;
  location: string;
  workplace: string;
  employment_type: string;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string;
  salary_period: string;
  salary_public: number;
  description: string;
  questions: string;
  status: JobStatus;
  confidential: number;
  approval_status: string;
  template: string;
  created_by: string | null;
  published_at: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface StageRow {
  id: string;
  job_id: string;
  name: string;
  kind: StageKind;
  position: number;
  criteria: string;
  kit: string;
  cal_event_type_id: string | null;
  created_at: string;
}

export function stageDto(s: StageRow) {
  return { id: s.id, name: s.name, kind: s.kind, position: s.position, criteria: parseJson<Criterion[]>(s.criteria, []), kit: parseJson<string[]>(s.kit, []) };
}
export type StageDto = ReturnType<typeof stageDto>;

export function jobDto(j: JobRow) {
  return {
    id: j.id,
    slug: j.slug,
    title: j.title,
    department: j.department,
    location: j.location,
    workplace: j.workplace,
    employmentType: j.employment_type,
    salaryMin: j.salary_min,
    salaryMax: j.salary_max,
    salaryCurrency: j.salary_currency,
    salaryPeriod: j.salary_period,
    salaryPublic: j.salary_public === 1,
    description: j.description,
    questions: parseJson<Question[]>(j.questions, []),
    status: j.status,
    confidential: j.confidential === 1,
    approvalStatus: j.approval_status,
    publishedAt: j.published_at,
    closedAt: j.closed_at,
    createdAt: j.created_at,
    updatedAt: j.updated_at,
  };
}
export type JobDto = ReturnType<typeof jobDto>;

/** El puesto como lo ve esta persona: sin salario oculto ni reglas de knock-out si no gestiona el puesto. */
function jobFor(j: JobRow, access: { admin: boolean; jobRole: TeamRole | null }): JobDto {
  const dto = jobDto(j);
  const out = canSeeJobSalary({ ...access, salaryPublic: dto.salaryPublic }) ? dto : { ...dto, salaryMin: null, salaryMax: null };
  return canManageJob(access) ? out : { ...out, questions: [] };
}

/** Predicado SQL de puestos que la persona ve (alias `j`). Ver canSeeJob. */
export function visibleJobsSql(actor: HiringActor, alias = 'j'): { sql: string; args: string[] } {
  if (actor.admin) return { sql: '1 = 1', args: [] };
  return {
    sql: `((${alias}.status = 'published' AND ${alias}.confidential = 0) OR EXISTS (SELECT 1 FROM hiring_job_members vm WHERE vm.job_id = ${alias}.id AND vm.user_id = ?))`,
    args: [actor.person],
  };
}

export async function getJobRow(ws: string, id: string): Promise<JobRow | null> {
  return ((await getDb().prepare('SELECT * FROM hiring_jobs WHERE id = ? AND workspace_id = ?').get(id, ws)) as JobRow | undefined) ?? null;
}

export async function listStages(jobId: string): Promise<StageRow[]> {
  return (await getDb().prepare('SELECT * FROM hiring_stages WHERE job_id = ? ORDER BY position, created_at').all(jobId)) as StageRow[];
}

export interface TeamMember {
  userId: string;
  role: TeamRole;
  name: string | null;
  email: string;
}

export async function listTeam(jobId: string): Promise<TeamMember[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT m.user_id, m.role, u.name, u.email FROM hiring_job_members m JOIN users u ON u.id = m.user_id WHERE m.job_id = ?
       ORDER BY CASE m.role WHEN 'hiring_manager' THEN 0 WHEN 'recruiter' THEN 1 ELSE 2 END, u.name`,
    )
    .all(jobId)) as Array<{ user_id: string; role: TeamRole; name: string | null; email: string }>;
  return rows.map((r) => ({ userId: r.user_id, role: r.role, name: r.name, email: r.email }));
}

export interface JobListItem extends JobDto {
  myRole: TeamRole | null;
  /** Candidatos activos (solo si la persona ve el pipeline del puesto). */
  activeCount: number | null;
  canManage: boolean;
}

export async function listJobs(actor: HiringActor, opts: { status?: string; q?: string } = {}): Promise<JobListItem[]> {
  const vis = visibleJobsSql(actor);
  const where = ['j.workspace_id = ?', vis.sql];
  const args: Array<string> = [actor.ws, ...vis.args];
  if (opts.status && opts.status !== 'all') {
    where.push('j.status = ?');
    args.push(opts.status);
  } else if (!opts.status) {
    where.push("j.status != 'archived'");
  }
  if (opts.q?.trim()) {
    where.push('(j.title LIKE ? OR j.department LIKE ? OR j.location LIKE ?)');
    const like = `%${opts.q.trim().slice(0, 100)}%`;
    args.push(like, like, like);
  }
  const rows = (await getDb()
    .prepare(
      `SELECT j.*, (SELECT role FROM hiring_job_members m WHERE m.job_id = j.id AND m.user_id = ?) AS my_role,
              (SELECT COUNT(*) FROM hiring_applications a WHERE a.job_id = j.id AND a.status = 'active') AS active_count
       FROM hiring_jobs j WHERE ${where.join(' AND ')}
       ORDER BY CASE j.status WHEN 'published' THEN 0 WHEN 'draft' THEN 1 WHEN 'closed' THEN 2 ELSE 3 END, j.updated_at DESC LIMIT 500`,
    )
    .all(actor.person, ...args)) as Array<JobRow & { my_role: TeamRole | null; active_count: number }>;
  return rows.map((r) => {
    const manage = canManageJob({ admin: actor.admin, jobRole: r.my_role });
    return { ...jobFor(r, { admin: actor.admin, jobRole: r.my_role }), myRole: r.my_role, activeCount: manage ? Number(r.active_count) : null, canManage: manage };
  });
}

export interface JobDetail {
  job: JobDto;
  /** Hay aprobadores en Ajustes: publicar pide la cadena. */
  needsApproval?: boolean;
  approval?: Array<{ id: string; position: number; userId: string; name: string; status: string; note: string; decidedAt: string | null }>;
  stages: StageDto[];
  team: TeamMember[];
  myRole: TeamRole | null;
  canManage: boolean;
}

export async function getJob(actor: HiringActor, id: string): Promise<JobDetail | null> {
  const row = await getJobRow(actor.ws, id);
  if (!row) return null;
  const role = await jobRole(id, actor.person);
  if (!canSeeJob({ admin: actor.admin, jobRole: role, status: row.status, confidential: row.confidential === 1 })) return null;
  // Fuera del equipo: el aviso publicado y nada más (ni etapas, ni quién contrata).
  const inside = actor.admin || role != null;
  const [stages, team] = inside ? await Promise.all([listStages(id), listTeam(id)]) : [[], []];
  const out: JobDetail = { job: jobFor(row, { admin: actor.admin, jobRole: role }), stages: stages.map(stageDto), team, myRole: role, canManage: canManageJob({ admin: actor.admin, jobRole: role }) };
  if (inside) {
    const { listChain } = await import('./approvals');
    out.approval = await listChain(actor.ws, 'job', id);
    out.needsApproval = parseJson<string[]>((await ensureSettings(actor.ws)).job_approvers, []).length > 0;
  }
  return out;
}

export const jobInputSchema = z.object({
  title: z.string().trim().min(1).max(160),
  department: z.string().trim().max(80).optional(),
  location: z.string().trim().max(120).optional(),
  workplace: z.enum(['onsite', 'hybrid', 'remote']).optional(),
  employmentType: z.enum(['full_time', 'part_time', 'contract', 'temporary', 'internship']).optional(),
  salaryMin: z.number().int().min(0).max(100_000_000).nullable().optional(),
  salaryMax: z.number().int().min(0).max(100_000_000).nullable().optional(),
  salaryCurrency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).optional(),
  salaryPeriod: z.enum(['year', 'month', 'hour']).optional(),
  salaryPublic: z.boolean().optional(),
  description: z.string().max(20_000).optional(),
  questions: z.array(questionSchema).max(MAX_QUESTIONS).optional(),
  status: z.enum(['draft', 'published', 'closed', 'archived']).optional(),
  confidential: z.boolean().optional(),
  template: z.string().trim().max(60).optional(),
});
export type JobInput = z.infer<typeof jobInputSchema>;

async function uniqueSlug(ws: string, title: string, exceptId?: string): Promise<string> {
  const root = slugify(title);
  const db = getDb();
  let slug = root;
  for (let i = 2; ; i++) {
    const hit = (await db.prepare('SELECT id FROM hiring_jobs WHERE workspace_id = ? AND slug = ?').get(ws, slug)) as { id: string } | undefined;
    if (!hit || hit.id === exceptId) return slug;
    slug = `${root}-${i}`;
  }
}

function checkSalary(min: number | null | undefined, max: number | null | undefined) {
  if (min != null && max != null && min > max) throw new HiringError('invalid_salary');
}

function checkQuestions(qs: Question[]) {
  const ids = new Set<string>();
  for (const q of qs) {
    if (ids.has(q.id)) throw new HiringError('duplicate_question');
    ids.add(q.id);
    if (q.type === 'select' && q.options.length === 0) throw new HiringError('question_options');
  }
}

/** Crea un puesto (borrador). Quien lo crea queda como recruiter. Con `template`, arranca de una plantilla integrada o del workspace. */
/** Crear puestos: admins, o cualquiera con Hiring si un admin lo habilita en Ajustes. */
export function canCreateJobs(actor: HiringActor, settings: Pick<SettingsRow, 'members_create_jobs'>): boolean {
  return actor.admin || settings.members_create_jobs === 1;
}

export async function createJob(actor: HiringActor, input: JobInput, locale = 'en'): Promise<JobDetail> {
  const settings = await ensureSettings(actor.ws, locale);
  if (!canCreateJobs(actor, settings)) throw new HiringError('forbidden', 403);
  let base: Partial<JobInput> = {};
  if (input.template) {
    const builtin = jobTemplate(settings.locale, input.template) ?? jobTemplate(locale, input.template);
    if (builtin) base = { department: builtin.department, employmentType: builtin.employmentType, description: builtin.description, questions: builtin.questions };
    else {
      const t = (await getDb().prepare("SELECT subject, body FROM hiring_templates WHERE id = ? AND workspace_id = ? AND kind = 'job'").get(input.template, actor.ws)) as
        | { subject: string; body: string }
        | undefined;
      if (t) {
        const saved = parseJson<Partial<JobInput>>(t.body, {});
        base = { department: saved.department, employmentType: saved.employmentType, description: saved.description, questions: saved.questions, workplace: saved.workplace };
      }
    }
  }
  const merged = { ...base, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) } as JobInput;
  checkSalary(merged.salaryMin, merged.salaryMax);
  const questions = merged.questions ?? [];
  checkQuestions(questions);
  const id = newId('job');
  const ts = nowIso();
  const db = getDb();
  await db
    .prepare(
      `INSERT INTO hiring_jobs (id, workspace_id, slug, title, department, location, workplace, employment_type, salary_min, salary_max, salary_currency, salary_period,
        salary_public, description, questions, status, confidential, template, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      actor.ws,
      await uniqueSlug(actor.ws, merged.title),
      merged.title,
      merged.department ?? '',
      merged.location ?? '',
      merged.workplace ?? 'onsite',
      merged.employmentType ?? 'full_time',
      merged.salaryMin ?? null,
      merged.salaryMax ?? null,
      merged.salaryCurrency ?? 'USD',
      merged.salaryPeriod ?? 'year',
      merged.salaryPublic ? 1 : 0,
      merged.description ?? '',
      JSON.stringify(questions),
      merged.confidential ? 1 : 0,
      input.template ?? '',
      actor.person,
      ts,
      ts,
    );
  await db.prepare('INSERT INTO hiring_job_members (job_id, user_id, role, created_at) VALUES (?, ?, ?, ?)').run(id, actor.person, 'recruiter', ts);
  let pos = 0;
  for (const s of defaultStages(settings.locale)) {
    await db
      .prepare('INSERT INTO hiring_stages (id, job_id, name, kind, position, criteria, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(newId('stg'), id, s.name, s.kind, pos++, JSON.stringify(s.criteria), ts);
  }
  if (input.status && input.status !== 'draft') await updateJob(actor, id, { status: input.status });
  return (await getJob(actor, id))!;
}

export const duplicateJobSchema = z.object({ title: z.string().trim().min(1).max(160).optional() });

/**
 * Copia un puesto como borrador nuevo: detalles, descripción, formulario,
 * etapas (con criterios y kit) y el equipo que hoy sigue con Hiring. No copia
 * candidatos, aprobaciones ni fechas de publicación; si hay aprobadores en
 * Ajustes, la copia pide su propia cadena. Hace falta poder crear puestos y
 * gestionar el original (para ver su salario y su formulario).
 */
export async function duplicateJob(actor: HiringActor, sourceId: string, opts: { title?: string } = {}): Promise<JobDetail> {
  const settings = await ensureSettings(actor.ws);
  if (!canCreateJobs(actor, settings)) throw new HiringError('forbidden', 403);
  const src = await requireManage(actor, sourceId);
  const title = (opts.title?.trim() || src.title).slice(0, 160);
  const id = newId('job');
  const ts = nowIso();
  const db = getDb();
  await db
    .prepare(
      `INSERT INTO hiring_jobs (id, workspace_id, slug, title, department, location, workplace, employment_type, salary_min, salary_max, salary_currency, salary_period,
        salary_public, description, questions, status, confidential, template, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      actor.ws,
      await uniqueSlug(actor.ws, title),
      title,
      src.department,
      src.location,
      src.workplace,
      src.employment_type,
      src.salary_min,
      src.salary_max,
      src.salary_currency,
      src.salary_period,
      src.salary_public,
      src.description,
      src.questions,
      src.confidential,
      src.template,
      actor.person,
      ts,
      ts,
    );
  // El equipo: solo quien hoy puede usar Hiring. Quien duplica queda adentro (como recruiter si no estaba).
  const people = new Set((await listOwnerSpacePeople(actor.ws, { app: 'hiring' })).map((p) => p.id));
  const team = (await listTeam(sourceId)).filter((m) => people.has(m.userId));
  if (!team.some((m) => m.userId === actor.person)) team.push({ userId: actor.person, role: 'recruiter', name: null, email: '' });
  for (const m of team) await db.prepare('INSERT INTO hiring_job_members (job_id, user_id, role, created_at) VALUES (?, ?, ?, ?)').run(id, m.userId, m.role, ts);
  for (const s of await listStages(sourceId)) {
    await db
      .prepare('INSERT INTO hiring_stages (id, job_id, name, kind, position, criteria, kit, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(newId('stg'), id, s.name, s.kind, s.position, s.criteria, s.kit ?? '[]', ts);
  }
  return (await getJob(actor, id))!;
}

export async function requireManage(actor: HiringActor, jobId: string): Promise<JobRow> {
  const job = await getJobRow(actor.ws, jobId);
  if (!job) throw new HiringError('not_found', 404);
  if (!canManageJob({ admin: actor.admin, jobRole: await jobRole(jobId, actor.person) })) throw new HiringError('forbidden', 403);
  return job;
}

export async function updateJob(actor: HiringActor, id: string, patch: Partial<JobInput>): Promise<JobDetail> {
  const cur = await requireManage(actor, id);
  const next = {
    title: patch.title ?? cur.title,
    department: patch.department ?? cur.department,
    location: patch.location ?? cur.location,
    workplace: patch.workplace ?? cur.workplace,
    employment_type: patch.employmentType ?? cur.employment_type,
    salary_min: patch.salaryMin === undefined ? cur.salary_min : patch.salaryMin,
    salary_max: patch.salaryMax === undefined ? cur.salary_max : patch.salaryMax,
    salary_currency: patch.salaryCurrency ?? cur.salary_currency,
    salary_period: patch.salaryPeriod ?? cur.salary_period,
    salary_public: patch.salaryPublic === undefined ? cur.salary_public : patch.salaryPublic ? 1 : 0,
    description: patch.description ?? cur.description,
    questions: patch.questions ? JSON.stringify(patch.questions) : cur.questions,
    status: patch.status ?? cur.status,
    confidential: patch.confidential === undefined ? cur.confidential : patch.confidential ? 1 : 0,
  };
  checkSalary(next.salary_min, next.salary_max);
  if (patch.questions) checkQuestions(patch.questions);
  if (next.status === 'published' && !next.description.trim()) throw new HiringError('description_required');
  // Lo aprobado es este título, este salario y esta visibilidad: si cambian, hay que aprobar de nuevo.
  const settingsNow = await ensureSettings(actor.ws);
  const chainOn = parseJson<string[]>(settingsNow.job_approvers, []).length > 0;
  const materialChange =
    next.title !== cur.title ||
    next.salary_min !== cur.salary_min ||
    next.salary_max !== cur.salary_max ||
    next.salary_currency !== cur.salary_currency ||
    next.salary_period !== cur.salary_period ||
    (next.salary_public === 1 && cur.salary_public !== 1) ||
    (next.confidential === 0 && cur.confidential === 1);
  let approvalStatus = cur.approval_status;
  if (chainOn && materialChange) {
    if (cur.status === 'published') throw new HiringError('close_to_edit', 409);
    if (cur.approval_status === 'approved' || cur.approval_status === 'pending') {
      approvalStatus = 'stale';
      await getDb().prepare("DELETE FROM hiring_approvals WHERE workspace_id = ? AND subject_type = 'job' AND subject_id = ?").run(actor.ws, id);
    }
  }
  // Con aprobadores en Ajustes, nadie publica sin la cadena completa: ni un admin, ni al reabrir, por ningún camino.
  if (chainOn && next.status === 'published' && cur.status !== 'published' && approvalStatus !== 'approved') {
    throw new HiringError('approval_required', 409);
  }
  const ts = nowIso();
  const slug = patch.title && patch.title !== cur.title && cur.status === 'draft' ? await uniqueSlug(actor.ws, patch.title, id) : cur.slug;
  await getDb()
    .prepare(
      `UPDATE hiring_jobs SET slug = ?, title = ?, department = ?, location = ?, workplace = ?, employment_type = ?, salary_min = ?, salary_max = ?, salary_currency = ?,
        salary_period = ?, salary_public = ?, description = ?, questions = ?, status = ?, confidential = ?, approval_status = ?,
        published_at = CASE WHEN ? = 'published' AND published_at IS NULL THEN ? ELSE published_at END,
        closed_at = CASE WHEN ? IN ('closed','archived') THEN COALESCE(closed_at, ?) WHEN ? = 'published' THEN NULL ELSE closed_at END,
        updated_at = ? WHERE id = ?`,
    )
    .run(
      slug,
      next.title,
      next.department,
      next.location,
      next.workplace,
      next.employment_type,
      next.salary_min,
      next.salary_max,
      next.salary_currency,
      next.salary_period,
      next.salary_public,
      next.description,
      next.questions,
      next.status,
      next.confidential,
      approvalStatus,
      next.status,
      ts,
      next.status,
      ts,
      next.status,
      ts,
      id,
    );
  return (await getJob(actor, id))!;
}

/** Borra el puesto y sus postulaciones (los candidatos quedan, con sus otras postulaciones). */
export async function deleteJob(actor: HiringActor, id: string): Promise<void> {
  await requireManage(actor, id);
  const db = getDb();
  const apps = (await db.prepare('SELECT id FROM hiring_applications WHERE job_id = ?').all(id)) as Array<{ id: string }>;
  for (const a of apps) await deleteApplicationRows(a.id);
  await db.prepare("DELETE FROM hiring_approvals WHERE workspace_id = ? AND subject_type = 'job' AND subject_id = ?").run(actor.ws, id);
  await db.prepare('DELETE FROM hiring_stages WHERE job_id = ?').run(id);
  await db.prepare('DELETE FROM hiring_job_members WHERE job_id = ?').run(id);
  await db.prepare('DELETE FROM hiring_jobs WHERE id = ? AND workspace_id = ?').run(id, actor.ws);
}

export async function deleteApplicationRows(appId: string): Promise<void> {
  const db = getDb();
  // Los tipos de evento de Cal de sus entrevistas dejan de aceptar reservas.
  await db.prepare("UPDATE calendar_event_types SET active = 0 WHERE kind = 'hiring' AND id IN (SELECT event_type_id FROM hiring_interviews WHERE application_id = ?)").run(appId);
  await db.prepare("DELETE FROM hiring_approvals WHERE subject_type = 'offer' AND subject_id IN (SELECT id FROM hiring_offers WHERE application_id = ?)").run(appId);
  for (const t of ['hiring_evaluators', 'hiring_scorecards', 'hiring_interviews', 'hiring_offers']) await db.prepare(`DELETE FROM ${t} WHERE application_id = ?`).run(appId);
  await db.prepare('DELETE FROM hiring_events WHERE application_id = ?').run(appId);
  await db.prepare('DELETE FROM hiring_applications WHERE id = ?').run(appId);
}

export const teamSchema = z.array(z.object({ userId: z.string().min(1).max(80), role: z.enum(TEAM_ROLES) })).max(50);

/** Reemplaza el equipo del puesto. Solo personas del workspace con Hiring. */
export async function setTeam(actor: HiringActor, jobId: string, members: z.infer<typeof teamSchema>): Promise<TeamMember[]> {
  await requireManage(actor, jobId);
  const people = new Set((await listOwnerSpacePeople(actor.ws, { app: 'hiring' })).map((p) => p.id));
  const seen = new Set<string>();
  for (const m of members) {
    if (!people.has(m.userId)) throw new HiringError('invalid_member');
    if (seen.has(m.userId)) throw new HiringError('duplicate_member');
    seen.add(m.userId);
  }
  const db = getDb();
  const ts = nowIso();
  await db.prepare('DELETE FROM hiring_job_members WHERE job_id = ?').run(jobId);
  for (const m of members) await db.prepare('INSERT INTO hiring_job_members (job_id, user_id, role, created_at) VALUES (?, ?, ?, ?)').run(jobId, m.userId, m.role, ts);
  // Quien sale del equipo deja de evaluar (y de ver) las postulaciones del puesto.
  await db
    .prepare(
      `DELETE FROM hiring_evaluators WHERE application_id IN (SELECT id FROM hiring_applications WHERE job_id = ?)
       AND user_id NOT IN (SELECT user_id FROM hiring_job_members WHERE job_id = ?)`,
    )
    .run(jobId, jobId);
  return listTeam(jobId);
}

export const stagesSchema = z
  .array(z.object({ id: z.string().max(60).optional(), name: z.string().trim().min(1).max(60), kind: z.enum(STAGE_KINDS), criteria: z.array(criterionSchema).max(MAX_CRITERIA).default([]), kit: z.array(z.string().trim().min(1).max(300)).max(15).default([]) }))
  .min(2)
  .max(MAX_STAGES);

/** Reemplaza las etapas: la primera es "applied" y tiene que haber una "hired". No se borra una etapa con candidatos. */
export async function setStages(actor: HiringActor, jobId: string, stages: z.infer<typeof stagesSchema>): Promise<StageDto[]> {
  await requireManage(actor, jobId);
  if (stages[0].kind !== 'applied' || stages.filter((s) => s.kind === 'applied').length !== 1) throw new HiringError('stages_applied_first');
  if (stages.filter((s) => s.kind === 'hired').length !== 1) throw new HiringError('stages_one_hired');
  const db = getDb();
  const current = await listStages(jobId);
  const keep = new Set(stages.map((s) => s.id).filter(Boolean));
  for (const s of current) {
    if (keep.has(s.id)) continue;
    const used = await db.prepare('SELECT 1 FROM hiring_applications WHERE stage_id = ? LIMIT 1').get(s.id);
    if (used) throw new HiringError('stage_not_empty', 409, { stage: s.name });
  }
  const ts = nowIso();
  for (const s of current) if (!keep.has(s.id)) await db.prepare('DELETE FROM hiring_stages WHERE id = ?').run(s.id);
  let pos = 0;
  for (const s of stages) {
    const exists = s.id && current.some((c) => c.id === s.id);
    if (exists) {
      await db.prepare('UPDATE hiring_stages SET name = ?, kind = ?, position = ?, criteria = ?, kit = ? WHERE id = ? AND job_id = ?').run(s.name, s.kind, pos++, JSON.stringify(s.criteria), JSON.stringify(s.kit), s.id!, jobId);
    } else {
      await db
        .prepare('INSERT INTO hiring_stages (id, job_id, name, kind, position, criteria, kit, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(newId('stg'), jobId, s.name, s.kind, pos++, JSON.stringify(s.criteria), JSON.stringify(s.kit), ts);
    }
  }
  await db.prepare('UPDATE hiring_jobs SET updated_at = ? WHERE id = ?').run(ts, jobId);
  return (await listStages(jobId)).map(stageDto);
}

/** Personas del workspace con Hiring (para armar el equipo). */
export async function hiringPeople(ws: string) {
  return listOwnerSpacePeople(ws, { app: 'hiring' });
}
