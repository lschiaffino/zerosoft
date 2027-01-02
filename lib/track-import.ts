/**
 * Track — import: vista previa y escritura de lo que dejó la etapa de lectura
 * en import_job_items (issues normalizados de lib/track-import-map.ts y, desde
 * la API de Linear, también teams, projects, cycles, comentarios, adjuntos y
 * relaciones: lib/track-linear-import.ts).
 *
 * - Teams: el elegido, o uno nuevo por team de la fuente (team de Linear con
 *   su clave y sus workflow states en orden, proyecto de Jira, repo de
 *   GitHub, columna del CSV). Un team privado de Linear queda privado para
 *   sus miembros.
 * - Status: por nombre dentro del team; si no existe se crea con su
 *   categoría. Sin nombre (GitHub, Triage de Linear) va al primero de la
 *   categoría. El estado Triage de Linear deja el issue en la cola de triage.
 * - Projects de Linear → projects de Track (lead, miembros, teams, estado,
 *   prioridad, fechas, descripción, milestones y updates con su health).
 * - Personas: por email (o nombre) contra los miembros del workspace; quien no
 *   está queda sin responsable y aparece en la vista previa.
 * - Labels del workspace, cycles del team y milestones se crean una vez.
 * - Comentarios con su fecha y su hilo; si el autor no es miembro, lo firma
 *   quien importa con el nombre original arriba.
 * - Adjuntos de Linear (links): un PR de GitHub va a la sección GitHub del
 *   issue; el resto a sus links.
 * - Relaciones: bloquea, duplicado y relacionado (similar de Linear).
 * - Dependencias entre projects de Linear: el de origen bloquea al
 *   relacionado (las ancladas a un milestone quedan ancladas al mismo
 *   milestone importado); sin ciclos ni repetidas.
 * - Labels de Linear (aunque no los use ningún issue) y sus vistas guardadas:
 *   las de un team en ese team, las del workspace en Issues, con el filtro
 *   traducido por lib/track-linear-views.
 *
 * Reimportar no duplica (ids externos en import_external_ids): lo que cambió
 * en la fuente después de la última vez (updatedAt más nuevo que el del
 * issue en Track) se actualiza; si se editó en Track después, queda lo de
 * Track. Suma solo los comentarios, adjuntos y relaciones nuevos.
 *
 * Inserta directo (sin notificaciones ni webhooks: es una mudanza, no
 * actividad nueva).
 */
import { ensureWorkspace, listOwnerSpacePeople } from './workspace';
import { getDb, type TrackStatusRow } from './db';
import {
  getExternalId,
  getExternalIds,
  listImportItemsOfKinds,
  setExternalId,
  type ImportJob,
  type StagedItem,
} from './import-jobs';
import { createCycle, createProject, createStatus, DEFAULT_STATUS_NAMES, getProject, getProjectBySlug, listStatuses, nextIdentifier } from './track-data';
import { projectSlug, shortProjectKey } from './track-tasks';
import { normalizeIssueLabels, trackWorkspaceId, listLabels } from './track-labels';
import { createPlan, createPlanMilestone, logEvent, scopeWhere, type WorkspaceScope } from './track-plans';
import { wouldCycle, type PlanDependencyEdge } from './track-plan-dependency-core';
import { createInitiative } from './track-initiatives';
import { upsertExternalRef } from './track-integrations';
import type { NormalizedComment, NormalizedIssue, TrackImportSource } from './track-import-map';
import { fetchLinearUpload, LINEAR_UPLOAD_RE } from './track-linear-import';
import { saveUpload } from './uploads';
import { markdownToBlocks } from './docs-import';
import { sanitizeDocsHtml } from './docs-sanitize';
import { stringifyBlocks } from './docs-types';
import { planStatusForName } from './track-plan-statuses';
import { linkImportedDocument } from './track-documents';
import type { ImportPerson, LinearDocumentItem, LinearInitiativeItem, LinearAttachmentItem, LinearCycleItem, LinearLabelItem, LinearPlanDependencyItem, LinearPlanItem, LinearRelationItem, LinearTeamItem, LinearUserItem } from './track-linear-import';
import { convertLinearFilter, linearLayout, linearOrdering, linearTypeCategory, linearViewFilters, type LinearViewItem, type LinearViewResolver } from './track-linear-views';
import { createLabel } from './track-labels';
import { nfc } from './track-search-text';
import type { LinearTemplateItem } from './track-linear-templates';
import { createTemplate, getTemplate, updateTemplate } from './track-templates';

export interface TrackImportOptions {
  /** 'new' = un proyecto por proyecto de la fuente; si no, el id del proyecto destino. */
  target: string;
}

interface Member {
  id: string;
  email: string;
  name: string | null;
}

export function trackImportWorkspace(job: Pick<ImportJob, 'team_id' | 'workspace_id'>): string {
  return trackWorkspaceId(job.team_id, job.workspace_id);
}

/** Fuente para los ids externos: Linear por CSV o por API comparte ids (ENG-12). */
export function externalSource(source: string): string {
  if (source === 'linear' || source === 'linear_csv') return 'linear';
  // Jira por API o CSV comparte ids (la key PROJ-3).
  if (source === 'jira_csv' || source === 'jira') return 'jira';
  if (source === 'github') return 'github';
  if (source === 'asana') return 'asana';
  if (source === 'shortcut') return 'shortcut';
  return 'csv';
}

export function trackSourceKind(source: string): TrackImportSource {
  return externalSource(source) as TrackImportSource;
}

export async function listMembers(job: Pick<ImportJob, 'team_id' | 'workspace_id'>): Promise<Member[]> {
  const db = getDb();
  if (job.team_id) {
    return (await db
      .prepare('SELECT u.id, u.email, u.name FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ?')
      .all(job.team_id)) as Member[];
  }
  return (await listOwnerSpacePeople(job.workspace_id, {}, db)).map((p) => ({ id: p.id, email: p.email, name: p.name })) as Member[];
}

/** Persona de la fuente → miembro: email, nombre, o login igual a la parte local del email. */
export function matchMember(members: Member[], person: { email?: string | null; name?: string | null } | null | undefined): Member | null {
  if (!person) return null;
  const email = person.email?.trim().toLowerCase();
  const name = person.name?.trim().toLowerCase();
  if (email) {
    const m = members.find((x) => x.email.toLowerCase() === email);
    if (m) return m;
  }
  if (name) {
    return (
      members.find((x) => (x.name ?? '').trim().toLowerCase() === name) ??
      members.find((x) => x.email.toLowerCase().split('@')[0] === name) ??
      null
    );
  }
  return null;
}

function personLabel(p: { email?: string | null; name?: string | null }): string {
  return (p.email || p.name || '').trim();
}

function targetOf(job: ImportJob): string {
  const t = (job.options as unknown as TrackImportOptions).target;
  return typeof t === 'string' && t ? t : 'new';
}

function scopeOf(job: ImportJob): WorkspaceScope {
  return { teamId: job.team_id, ownerId: job.workspace_id };
}

/** El estado Triage de Linear no es un status en Track: es la cola de triage. */
function statusFor(issue: NormalizedIssue): NormalizedIssue['status'] {
  return issue.triage ? { name: null, category: 'backlog' } : issue.status;
}

function byKind<T>(items: StagedItem[], kind: string): T[] {
  return items.filter((i) => i.kind === kind).map((i) => i.data as unknown as T);
}

// ---------- Vista previa ----------

export interface TrackImportPreview {
  [key: string]: unknown;
  /** Nombre del workspace de origen (Linear por API). */
  sourceName: string | null;
  issues: number;
  comments: number;
  alreadyImported: number;
  /** De los ya importados, cuántos cambiaron en la fuente y se van a actualizar. */
  toUpdate: number;
  projects: Array<{ name: string; issues: number; existing: string | null }>;
  plans: Array<{ name: string; issues: number; milestones: number; updates: number; existing: boolean }>;
  statuses: Array<{ name: string; category: string; issues: number; existing: boolean }>;
  people: Array<{ label: string; issues: number; member: string | null; inactive?: boolean }>;
  labels: { total: number; existing: number };
  cycles: number;
  milestones: number;
  estimates: number;
  relations: number;
  /** Dependencias entre projects (Linear). */
  planDependencies: number;
  attachments: number;
  initiatives: number;
  documents: number;
  /** Vistas guardadas de Linear (solo las de issues). */
  views: number;
  /** Plantillas de issue de Linear. */
  templates: number;
  triage: number;
  archived: number;
  priorities: Record<string, number>;
  sample: Array<{ key: string | null; title: string; status: string; assignee: string | null }>;
}

export async function trackPreview(job: ImportJob, items: StagedItem[]): Promise<TrackImportPreview> {
  const ws = trackImportWorkspace(job);
  const src = externalSource(job.source);
  const issues = byKind<NormalizedIssue>(items, 'issue');
  const teams = byKind<LinearTeamItem>(items, 'team');
  const plansIn = byKind<LinearPlanItem>(items, 'plan');
  const cycleItems = byKind<LinearCycleItem>(items, 'cycle');
  const users = byKind<LinearUserItem>(items, 'user');
  const org = byKind<{ name: string }>(items, 'org')[0];
  const members = await listMembers(job);
  const target = targetOf(job);
  const targetProject = target !== 'new' ? await getProject(target) : undefined;

  const already = await getExternalIds(ws, src, 'issue', issues.map((i) => i.extId));
  const teamExtIds = new Set([...issues.map((i) => i.project.extId), ...teams.map((t) => t.extId)]);
  const mappedProjects = await getExternalIds(ws, src, 'project', [...teamExtIds]);
  const mappedPlans = await getExternalIds(ws, src, 'plan', [...new Set([...plansIn.map((p) => p.extId), ...issues.map((i) => i.plan?.extId).filter((x): x is string => !!x)])]);

  // Ya importados que cambiaron en la fuente desde entonces.
  let toUpdate = 0;
  const alreadyIds = [...already.values()];
  if (alreadyIds.length) {
    const updatedAt = new Map<string, string>();
    for (let i = 0; i < alreadyIds.length; i += 400) {
      const chunk = alreadyIds.slice(i, i + 400);
      const rows = (await getDb()
        .prepare(`SELECT id, updated_at FROM track_issues_live WHERE id IN (${chunk.map(() => '?').join(',')})`)
        .all(...chunk)) as Array<{ id: string; updated_at: string }>;
      for (const r of rows) updatedAt.set(r.id, r.updated_at);
    }
    for (const issue of issues) {
      const local = already.get(issue.extId);
      const at = local ? updatedAt.get(local) : undefined;
      if (at && issue.updatedAt && issue.updatedAt > at) toUpdate += 1;
    }
  }

  const projects = new Map<string, { name: string; issues: number; existing: string | null }>();
  const statuses = new Map<string, { name: string; category: string; issues: number; existing: boolean }>();
  const people = new Map<string, { label: string; issues: number; member: string | null; inactive?: boolean }>();
  // Desactivados en la fuente: aparecen, pero no se ofrece invitarlos.
  const inactive = new Set(users.filter((u) => !u.active).map((u) => personLabel(u).toLowerCase()).filter(Boolean));
  const plans = new Map<string, { name: string; issues: number; milestones: number; updates: number; existing: boolean }>();
  const labelNames = new Set<string>();
  const cycles = new Set<string>();
  const milestones = new Set<string>();
  const priorities: Record<string, number> = { none: 0, urgent: 0, high: 0, medium: 0, low: 0 };
  let comments = items.filter((i) => i.kind === 'comment').length;
  let estimates = 0;
  let triage = 0;
  let archived = 0;

  // Status que ya existen: los del proyecto destino o los que nacen con un proyecto nuevo.
  const defaults = DEFAULT_STATUS_NAMES[(job.locale as 'en' | 'es' | 'pt') ?? 'en'] ?? DEFAULT_STATUS_NAMES.en;
  const existingStatusNames = new Set(
    (targetProject ? (await listStatuses(targetProject.id)).map((s) => s.name) : Object.values(defaults)).map((n) => n.toLowerCase()),
  );
  const projectNames = new Map<string, string>();
  for (const id of new Set(mappedProjects.values())) {
    const p = await getProject(id);
    if (p) projectNames.set(id, p.name);
  }
  const teamRow = (extId: string, name: string) => {
    const key = targetProject ? targetProject.id : extId;
    const row = projects.get(key) ?? {
      name: targetProject ? targetProject.name : name,
      issues: 0,
      existing: targetProject ? targetProject.name : (projectNames.get(mappedProjects.get(extId) ?? '') ?? null),
    };
    projects.set(key, row);
    return row;
  };
  for (const t of teams) teamRow(t.extId, t.name);
  for (const p of plansIn) {
    plans.set(p.extId, { name: p.name, issues: 0, milestones: p.milestones.length, updates: p.updates.length, existing: mappedPlans.has(p.extId) });
  }
  // Las personas de Linear (aunque no tengan issues asignados): así se ve quién falta invitar.
  for (const u of users.filter((x) => x.active)) {
    const label = personLabel(u);
    if (!label) continue;
    const m = matchMember(members, u);
    people.set(label.toLowerCase(), { label, issues: 0, member: m ? m.name || m.email : null });
  }
  for (const c of cycleItems) cycles.add(`${targetProject ? targetProject.id : c.teamExtId}|${c.extId}`);

  for (const issue of issues) {
    teamRow(issue.project.extId, issue.project.name).issues += 1;
    const projKey = targetProject ? targetProject.id : issue.project.extId;

    const status = statusFor(issue);
    if (status.name) {
      const key = status.name.toLowerCase();
      const s = statuses.get(key) ?? { name: status.name, category: status.category, issues: 0, existing: existingStatusNames.has(key) };
      s.issues += 1;
      statuses.set(key, s);
    } else {
      const key = `:${status.category}`;
      const s = statuses.get(key) ?? { name: '', category: status.category, issues: 0, existing: true };
      s.issues += 1;
      statuses.set(key, s);
    }

    if (issue.assignee && personLabel(issue.assignee)) {
      const label = personLabel(issue.assignee);
      const p = people.get(label.toLowerCase()) ?? { label, issues: 0, member: null as string | null, inactive: inactive.has(label.toLowerCase()) || undefined };
      const m = matchMember(members, issue.assignee);
      p.member = m ? m.name || m.email : null;
      p.issues += 1;
      people.set(label.toLowerCase(), p);
    }
    if (issue.plan) {
      const p = plans.get(issue.plan.extId) ?? { name: issue.plan.name, issues: 0, milestones: 0, updates: 0, existing: mappedPlans.has(issue.plan.extId) };
      p.issues += 1;
      plans.set(issue.plan.extId, p);
    }
    for (const l of issue.labels) labelNames.add(l.name.toLowerCase());
    if (issue.cycle) cycles.add(`${projKey}|${issue.cycle.extId}`);
    if (issue.milestone) milestones.add(`${projKey}|${issue.milestone.extId}`);
    if (issue.planMilestone && !plansIn.length) milestones.add(`plan|${issue.planMilestone.extId}`);
    if (issue.estimate != null) estimates += 1;
    if (issue.triage) triage += 1;
    if (issue.archivedAt) archived += 1;
    priorities[issue.priority] = (priorities[issue.priority] ?? 0) + 1;
    comments += issue.comments.length;
  }

  const existingLabels = new Set((await listLabels(ws)).map((l) => l.name.toLowerCase()));

  return {
    sourceName: org?.name || null,
    issues: issues.length,
    comments,
    alreadyImported: already.size,
    toUpdate,
    projects: [...projects.values()],
    plans: [...plans.values()],
    // Sin nombre (Triage de Linear, GitHub): van al primero de su categoría; no es un status a crear ni a mapear.
    statuses: [...statuses.values()].filter((x) => x.name).sort((a, b) => b.issues - a.issues),
    people: [...people.values()].sort((a, b) => Number(!!a.member) - Number(!!b.member) || b.issues - a.issues).slice(0, 100),
    labels: { total: labelNames.size, existing: [...labelNames].filter((n) => existingLabels.has(n)).length },
    cycles: cycles.size,
    milestones: milestones.size + plansIn.reduce((n, p) => n + p.milestones.length, 0),
    estimates,
    relations: items.filter((i) => i.kind === 'relation').length,
    planDependencies: items.filter((i) => i.kind === 'plan_dependency').length,
    attachments: items.filter((i) => i.kind === 'attachment').length,
    initiatives: items.filter((i) => i.kind === 'initiative').length,
    documents: items.filter((i) => i.kind === 'document').length,
    views: items.filter((i) => i.kind === 'view').length,
    templates: items.filter((i) => i.kind === 'template').length,
    triage,
    archived,
    priorities,
    sample: issues.slice(0, 5).map((i) => ({
      key: i.key ?? null,
      title: i.title,
      status: i.triage ? 'triage' : i.status.name || i.status.category,
      assignee: i.assignee ? personLabel(i.assignee) || null : null,
    })),
  };
}

// ---------- Escritura ----------

export interface TrackImportReport {
  [key: string]: unknown;
  issues: number;
  /** Ya importados que cambiaron en la fuente y se actualizaron. */
  updated: number;
  skipped: number;
  comments: number;
  projectsCreated: number;
  statusesCreated: number;
  cyclesCreated: number;
  milestonesCreated: number;
  plansCreated: number;
  initiativesCreated: number;
  /** Documentos de Linear → páginas de Docs (nuevas y actualizadas). */
  documents: number;
  /** Vistas guardadas de Linear (nuevas y actualizadas), y cuántas perdieron alguna condición que Track no expresa. */
  views: number;
  viewsPartial: number;
  /** Plantillas de issue de Linear (nuevas y actualizadas, una por team donde quedan). */
  templates: number;
  planUpdates: number;
  relations: number;
  /** Dependencias entre projects creadas. */
  planDependencies: number;
  attachments: number;
  /** Archivos subidos a Linear copiados a Track (y los que no se pudieron copiar). */
  uploads: number;
  uploadsFailed: number;
  unassigned: number;
  parents: number;
  /** Issues que no pudieron quedar con su ID de la fuente (número tomado en Track): sigue resolviendo como alias solo si está libre. */
  renumbered: Array<{ from: string; to: string }>;
  projects: Array<{ id: string; name: string }>;
  plans: Array<{ id: string; name: string }>;
}

export function emptyTrackReport(): TrackImportReport {
  return {
    issues: 0,
    updated: 0,
    skipped: 0,
    comments: 0,
    projectsCreated: 0,
    statusesCreated: 0,
    cyclesCreated: 0,
    milestonesCreated: 0,
    plansCreated: 0,
    initiativesCreated: 0,
    documents: 0,
    views: 0,
    viewsPartial: 0,
    templates: 0,
    planUpdates: 0,
    relations: 0,
    planDependencies: 0,
    attachments: 0,
    uploads: 0,
    uploadsFailed: 0,
    unassigned: 0,
    parents: 0,
    renumbered: [],
    projects: [],
    plans: [],
  };
}

/** Cachés de una tanda (proyectos, status, cycles, milestones y miembros). */
interface WriteCtx {
  job: ImportJob;
  ws: string;
  src: string;
  members: Member[];
  projects: Map<string, string>;
  statuses: Map<string, TrackStatusRow[]>;
  cycles: Map<string, string>;
  milestones: Map<string, string>;
  plans: Map<string, string>;
  /** Ids de Linear de personas, estados, teams y cycles (para las vistas guardadas), leídos una vez por tanda. */
  linearRefs?: LinearRefs;
  report: TrackImportReport;
}

/**
 * Slug (prefijo de los identificadores) del proyecto nuevo: la clave de la
 * fuente si la trae (team de Linear: ENG), si no una clave corta del nombre
 * ("Gen Proj" → GP) con un número si ya está tomada (GP2), en vez del nombre
 * entero (GEN-PROJ-0IDT-12).
 */
async function slugFrom(key: string | null | undefined, name: string): Promise<string | undefined> {
  if (key) return projectSlug(key).slice(0, 20) || undefined;
  const base = shortProjectKey(name);
  if (!base) return undefined;
  for (let n = 1; n <= 20; n++) {
    const candidate = n === 1 ? base : `${base}${n}`;
    if (!(await getProjectBySlug(candidate))) return candidate;
  }
  return base;
}

function reportProject(ctx: WriteCtx, id: string, name: string) {
  if (!ctx.report.projects.some((p) => p.id === id)) ctx.report.projects.push({ id, name });
}

/** Team mapeado (o null). */
async function mappedProject(ctx: WriteCtx, extId: string): Promise<string | null> {
  const target = targetOf(ctx.job);
  if (target !== 'new') return target;
  const cached = ctx.projects.get(extId);
  if (cached) return cached;
  const mapped = await getExternalId(ctx.ws, ctx.src, 'project', extId);
  const row = mapped ? await getProject(mapped) : undefined;
  if (!row) return null;
  ctx.projects.set(extId, row.id);
  reportProject(ctx, row.id, row.name);
  return row.id;
}

async function ensureProject(ctx: WriteCtx, project: NormalizedIssue['project']): Promise<string> {
  const existing = await mappedProject(ctx, project.extId);
  if (existing) return existing;
  const created = await createProject(
    ctx.job.workspace_id,
    ctx.job.team_id,
    { name: project.name, slug: await slugFrom(project.key, project.name), description: project.description ?? undefined },
    { locale: ctx.job.locale },
  );
  await setExternalId(ctx.ws, ctx.src, 'project', project.extId, created.id);
  ctx.projects.set(project.extId, created.id);
  ctx.report.projectsCreated += 1;
  reportProject(ctx, created.id, created.name);
  return created.id;
}

/**
 * Team de Linear: el team con su clave y, si se crea ahora, con los workflow
 * states de Linear en su orden (reemplazan a los de por defecto que no usa).
 */
async function ensureTeam(ctx: WriteCtx, team: LinearTeamItem): Promise<void> {
  if (targetOf(ctx.job) !== 'new') return;
  const existed = await mappedProject(ctx, team.extId);
  const projectId = existed ?? (await ensureProject(ctx, { extId: team.extId, name: team.name, key: team.key || null, description: team.description || null }));
  const db = getDb();
  if (team.triageEnabled) await db.prepare('UPDATE track_projects SET triage_enabled = 1 WHERE id = ?').run(projectId);
  if (existed) return;

  if (team.color) await db.prepare('UPDATE track_projects SET color = ? WHERE id = ?').run(team.color, projectId);
  if (team.private) {
    await db.prepare("UPDATE track_projects SET visibility = 'private' WHERE id = ?").run(projectId);
    const emails = new Set(team.memberEmails);
    const ids = new Set([ctx.job.user_id, ...ctx.members.filter((m) => emails.has(m.email.toLowerCase())).map((m) => m.id)]);
    for (const uid of ids) {
      await db.prepare('INSERT OR IGNORE INTO track_project_access (project_id, user_id, added_by) VALUES (?, ?, ?)').run(projectId, uid, ctx.job.user_id);
    }
  }

  const states = team.states.filter((s) => !s.triage);
  if (!states.length) return;
  const current = await listStatuses(projectId);
  const used = new Set<string>();
  for (const [i, s] of states.entries()) {
    const found = current.find((c) => !used.has(c.id) && c.name.toLowerCase() === s.name.toLowerCase());
    if (found) {
      used.add(found.id);
      await db.prepare('UPDATE track_statuses SET name = ?, position = ?, category = ?, color = COALESCE(?, color) WHERE id = ?').run(s.name, i, s.category, s.color, found.id);
    } else {
      const created = await createStatus(projectId, { name: s.name, category: s.category, color: s.color ?? undefined });
      used.add(created.id);
      await db.prepare('UPDATE track_statuses SET position = ? WHERE id = ?').run(i, created.id);
      ctx.report.statusesCreated += 1;
    }
  }
  // Los de por defecto que Linear no tiene (el team recién creado no tiene issues).
  for (const c of current.filter((x) => !used.has(x.id))) {
    const inUse = await db.prepare('SELECT 1 FROM track_issues WHERE status_id = ? LIMIT 1').get(c.id);
    if (!inUse) await db.prepare('DELETE FROM track_statuses WHERE id = ?').run(c.id);
  }
  ctx.statuses.delete(projectId);
}

async function ensureStatus(ctx: WriteCtx, projectId: string, status: NormalizedIssue['status']): Promise<string | null> {
  let list = ctx.statuses.get(projectId);
  if (!list) {
    list = await listStatuses(projectId);
    ctx.statuses.set(projectId, list);
  }
  if (status.name) {
    const byName = list.find((s) => s.name.toLowerCase() === status.name!.toLowerCase());
    if (byName) return byName.id;
    const created = await createStatus(projectId, { name: status.name, category: status.category, color: status.color ?? undefined });
    list.push(created);
    ctx.report.statusesCreated += 1;
    return created.id;
  }
  return (list.find((s) => s.category === status.category) ?? list.find((s) => s.category === 'todo') ?? list[0])?.id ?? null;
}

async function ensureCycle(ctx: WriteCtx, projectId: string, cycle: NonNullable<NormalizedIssue['cycle']>): Promise<string> {
  const key = `${projectId}:${cycle.extId}`;
  const cached = ctx.cycles.get(key);
  if (cached) return cached;
  const mapped = await getExternalId(ctx.ws, ctx.src, 'cycle', key);
  const exists = mapped ? await getDb().prepare('SELECT id FROM track_cycles WHERE id = ?').get(mapped) : null;
  let id = exists ? (mapped as string) : '';
  if (!id) {
    const endAt = cycle.endAt < cycle.startAt ? cycle.startAt : cycle.endAt;
    id = (await createCycle(projectId, { name: cycle.name.slice(0, 200), startAt: cycle.startAt, endAt }, { events: false })).id;
    await setExternalId(ctx.ws, ctx.src, 'cycle', key, id);
    ctx.report.cyclesCreated += 1;
  }
  ctx.cycles.set(key, id);
  return id;
}

async function ensureMilestone(ctx: WriteCtx, projectId: string, m: NonNullable<NormalizedIssue['milestone']>): Promise<string> {
  const key = `${projectId}:${m.extId}`;
  const cached = ctx.milestones.get(key);
  if (cached) return cached;
  const mapped = await getExternalId(ctx.ws, ctx.src, 'milestone', key);
  const exists = mapped ? await getDb().prepare('SELECT id FROM track_milestones WHERE id = ?').get(mapped) : null;
  let id = exists ? (mapped as string) : '';
  if (!id) {
    id = crypto.randomUUID();
    const now = new Date().toISOString();
    await getDb()
      .prepare('INSERT INTO track_milestones (id, project_id, name, description, target_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, projectId, m.name.slice(0, 200), '', m.targetDate ?? null, now, now);
    await setExternalId(ctx.ws, ctx.src, 'milestone', key, id);
    ctx.report.milestonesCreated += 1;
  }
  ctx.milestones.set(key, id);
  return id;
}

// ---------- Projects de Linear (planes) ----------

/** Nombres de fábrica de los estados de project en Linear (y los nuestros en inglés): esos van al estado de fábrica. */
const LINEAR_DEFAULT_PLAN_STATUS_NAMES = ['Backlog', 'Planned', 'In Progress', 'Started', 'Paused', 'Completed', 'Canceled', 'Cancelled'];

function reportPlan(ctx: WriteCtx, id: string, name: string) {
  if (!ctx.report.plans.some((p) => p.id === id)) ctx.report.plans.push({ id, name });
}

/** Project mapeado por id externo o, si no, uno del workspace con el mismo nombre. */
async function findPlan(ctx: WriteCtx, extId: string, name: string): Promise<{ id: string; updated_at: string } | null> {
  const cached = ctx.plans.get(extId);
  const db = getDb();
  const mapped = cached ?? (await getExternalId(ctx.ws, ctx.src, 'plan', extId));
  if (mapped) {
    const row = (await db.prepare('SELECT id, updated_at FROM track_plans WHERE id = ?').get(mapped)) as { id: string; updated_at: string } | undefined;
    if (row) return row;
  }
  const scope = scopeOf(ctx.job);
  const byName = (await db
    .prepare(
      scope.teamId
        ? 'SELECT id, updated_at FROM track_plans WHERE team_id = ? AND lower(name) = lower(?) LIMIT 1'
        : 'SELECT id, updated_at FROM track_plans WHERE team_id IS NULL AND owner_id = ? AND lower(name) = lower(?) LIMIT 1',
    )
    .get(scope.teamId ?? scope.ownerId, name)) as { id: string; updated_at: string } | undefined;
  if (byName) await setExternalId(ctx.ws, ctx.src, 'plan', extId, byName.id);
  return byName ?? null;
}

async function teamIdsFor(ctx: WriteCtx, teamExtIds: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const ext of teamExtIds) {
    const id = await mappedProject(ctx, ext);
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

function memberIds(ctx: WriteCtx, people: Array<ImportPerson | null>): string[] {
  return [...new Set(people.map((p) => matchMember(ctx.members, p)?.id).filter((x): x is string => !!x))];
}

async function addPlanLinks(planId: string, teamIds: string[], userIds: string[]): Promise<void> {
  const db = getDb();
  for (const t of teamIds) await db.prepare('INSERT OR IGNORE INTO track_plan_teams (plan_id, project_id) VALUES (?, ?)').run(planId, t);
  for (const u of userIds) await db.prepare('INSERT OR IGNORE INTO track_plan_members (plan_id, user_id) VALUES (?, ?)').run(planId, u);
}

async function ensurePlan(ctx: WriteCtx, plan: LinearPlanItem): Promise<string> {
  const db = getDb();
  const teamIds = await teamIdsFor(ctx, plan.teamExtIds);
  const lead = matchMember(ctx.members, plan.lead);
  const members = memberIds(ctx, plan.members);
  const found = await findPlan(ctx, plan.extId, plan.name);
  let id: string;
  if (found) {
    id = found.id;
    if (plan.updatedAt && plan.updatedAt > found.updated_at) {
      await db
        .prepare(
          `UPDATE track_plans SET name = ?, summary = ?, description = ?, status = ?, priority = ?, lead_id = COALESCE(?, lead_id),
             start_date = ?, target_date = ?, updated_at = ?,
             completed_at = CASE WHEN ? = 'completed' THEN COALESCE(completed_at, ?) ELSE NULL END
           WHERE id = ?`,
        )
        .run(plan.name, plan.summary, plan.description, plan.status, plan.priority, lead?.id ?? null, plan.startDate, plan.targetDate, plan.updatedAt, plan.status, plan.updatedAt, id);
    }
    await addPlanLinks(id, teamIds, members);
  } else {
    const startDate = plan.startDate && plan.targetDate && plan.startDate > plan.targetDate ? plan.targetDate : plan.startDate;
    const res = await createPlan(scopeOf(ctx.job), ctx.job.user_id, {
      name: plan.name,
      summary: plan.summary,
      description: plan.description,
      status: plan.status,
      priority: plan.priority,
      leadId: lead?.id ?? null,
      startDate,
      targetDate: plan.targetDate,
      color: plan.color ?? undefined,
      teamIds,
      memberIds: members,
    }, { events: false });
    if (!res.ok) throw new Error(`plan: ${res.error}`);
    id = res.plan.id;
    const at = plan.createdAt ?? new Date().toISOString();
    await db.prepare('UPDATE track_plans SET created_at = ?, updated_at = ? WHERE id = ?').run(at, plan.updatedAt ?? at, id);
    await setExternalId(ctx.ws, ctx.src, 'plan', plan.extId, id);
    ctx.report.plansCreated += 1;
  }
  // Estado propio de Linear (sus nombres son personalizables): el de fábrica si coincide, uno igual o uno nuevo de la categoría.
  if (plan.statusName && (!found || (plan.updatedAt && plan.updatedAt > found.updated_at))) {
    const statusId = await planStatusForName(scopeOf(ctx.job), plan.status, plan.statusName, LINEAR_DEFAULT_PLAN_STATUS_NAMES);
    if (statusId) await db.prepare('UPDATE track_plans SET status_id = ? WHERE id = ?').run(statusId, id);
  }
  ctx.plans.set(plan.extId, id);
  reportPlan(ctx, id, plan.name);

  for (const m of plan.milestones) await ensurePlanMilestone(ctx, id, m.extId, m.name, m.targetDate, m.description);
  for (const u of plan.updates) {
    if (await getExternalId(ctx.ws, ctx.src, 'plan_update', u.extId)) continue;
    const author = matchMember(ctx.members, u.user);
    // Autor que no es miembro: el update queda a nombre suyo (meta.importedAuthor), no de quien importa,
    // y no es editable como propio (la UI lo muestra con su nombre y sin editar).
    const meta = author || !u.user ? { source: 'linear' } : { source: 'linear', importedAuthor: { name: u.user.name ?? null, email: u.user.email ?? null } };
    const uid = crypto.randomUUID();
    const at = u.createdAt ?? new Date().toISOString();
    await db
      .prepare('INSERT INTO track_plan_updates (id, plan_id, user_id, health, body, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(uid, id, author?.id ?? ctx.job.user_id, u.health, u.body, JSON.stringify(meta), at);
    await setExternalId(ctx.ws, ctx.src, 'plan_update', u.extId, uid);
    ctx.report.planUpdates += 1;
  }
  return id;
}

/** Project referido desde un issue (CSV: por nombre, sin item propio). */
async function ensurePlanRef(ctx: WriteCtx, ref: NonNullable<NormalizedIssue['plan']>, teamId: string): Promise<string | null> {
  const cached = ctx.plans.get(ref.extId);
  if (cached) {
    await addPlanLinks(cached, [teamId], []);
    return cached;
  }
  const found = await findPlan(ctx, ref.extId, ref.name);
  if (found) {
    ctx.plans.set(ref.extId, found.id);
    await addPlanLinks(found.id, [teamId], []);
    reportPlan(ctx, found.id, ref.name);
    return found.id;
  }
  if (!ref.name.trim()) return null;
  const res = await createPlan(scopeOf(ctx.job), ctx.job.user_id, { name: ref.name, teamIds: [teamId] }, { events: false });
  if (!res.ok) return null;
  await setExternalId(ctx.ws, ctx.src, 'plan', ref.extId, res.plan.id);
  ctx.plans.set(ref.extId, res.plan.id);
  ctx.report.plansCreated += 1;
  reportPlan(ctx, res.plan.id, ref.name);
  return res.plan.id;
}

async function ensurePlanMilestone(ctx: WriteCtx, planId: string, extId: string, name: string, targetDate?: string | null, description?: string): Promise<string> {
  const key = `plan:${extId}`;
  const cached = ctx.milestones.get(key);
  if (cached) return cached;
  const db = getDb();
  const mapped = await getExternalId(ctx.ws, ctx.src, 'plan_milestone', extId);
  let id = mapped && (await db.prepare('SELECT id FROM track_plan_milestones WHERE id = ?').get(mapped)) ? mapped : '';
  if (!id) {
    const byName = (await db.prepare('SELECT id FROM track_plan_milestones WHERE plan_id = ? AND lower(name) = lower(?)').get(planId, name)) as { id: string } | undefined;
    id = byName?.id ?? (await createPlanMilestone(planId, ctx.job.user_id, { name: name.slice(0, 200), description, targetDate: targetDate ?? null }));
    if (!byName) ctx.report.milestonesCreated += 1;
    await setExternalId(ctx.ws, ctx.src, 'plan_milestone', extId, id);
  } else if (targetDate !== undefined) {
    await db.prepare('UPDATE track_plan_milestones SET name = ?, target_date = ? WHERE id = ?').run(name.slice(0, 200), targetDate ?? null, id);
  }
  ctx.milestones.set(key, id);
  return id;
}

// ---------- Archivos subidos a Linear ----------

/**
 * Copia a Track las imágenes y archivos de uploads.linear.app que aparecen en
 * el texto (piden la key de Linear y dejan de verse cuando se cierra Linear) y
 * cambia los links. Cada archivo se copia una vez (reimportar reusa la copia);
 * si falla, queda el link original y se cuenta.
 */
async function rehostUploads(ctx: WriteCtx, text: string): Promise<string> {
  if (ctx.src !== 'linear' || !ctx.job.secret || !text.includes('uploads.linear.app')) return text;
  const urls = [...new Set(text.match(LINEAR_UPLOAD_RE) ?? [])];
  let out = text;
  for (const url of urls) {
    let local = await getExternalId(ctx.ws, ctx.src, 'upload', url);
    if (!local) {
      const file = await fetchLinearUpload(ctx.job.secret, url);
      const name = decodeURIComponent(new URL(url).pathname.split('/').pop() || 'file');
      local = file ? await saveUpload('track', name, file.contentType, file.buffer).catch(() => null) : null;
      if (!local) {
        ctx.report.uploadsFailed += 1;
        continue;
      }
      await setExternalId(ctx.ws, ctx.src, 'upload', url, local);
      ctx.report.uploads += 1;
    }
    out = out.split(url).join(local);
  }
  return out;
}

// ---------- Issues ----------

async function insertActivity(issueId: string, userId: string, type: 'created' | 'comment', meta: Record<string, unknown>, at: string): Promise<void> {
  await getDb()
    .prepare('INSERT INTO track_issue_activities (id, issue_id, user_id, type, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(crypto.randomUUID(), issueId, userId, type, JSON.stringify(meta), at);
}

async function insertComment(ctx: WriteCtx, issueId: string, raw: NormalizedComment): Promise<void> {
  const ext = `${issueId}:${raw.extId}`;
  const c = { ...raw, body: await rehostUploads(ctx, raw.body) };
  const author = matchMember(ctx.members, { email: c.authorEmail, name: c.authorName });
  const original = (c.authorName || c.authorEmail || '').trim();
  const body = nfc((author || !original ? c.body : `**${original}**\n\n${c.body}`).slice(0, 5000));
  const db = getDb();
  const existing = await getExternalId(ctx.ws, ctx.src, 'comment', ext);
  if (existing) {
    // Editado en la fuente después de importarlo: se trae el texto nuevo.
    if (c.updatedAt) {
      await db
        .prepare('UPDATE track_issue_comments SET body = ?, updated_at = ? WHERE id = ? AND body != ? AND COALESCE(updated_at, created_at) < ?')
        .run(body, c.updatedAt, existing, body, c.updatedAt);
    }
    return;
  }
  const at = c.createdAt ?? new Date().toISOString();
  const parentId = c.parentExtId ? await getExternalId(ctx.ws, ctx.src, 'comment', `${issueId}:${c.parentExtId}`) : null;
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO track_issue_comments (id, issue_id, user_id, body, parent_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, issueId, author?.id ?? ctx.job.user_id, body, parentId, at, c.updatedAt && c.updatedAt !== c.createdAt ? c.updatedAt : null);
  await insertActivity(issueId, author?.id ?? ctx.job.user_id, 'comment', { commentId: id }, at);
  await setExternalId(ctx.ws, ctx.src, 'comment', ext, id);
  ctx.report.comments += 1;
}

async function existingIssue(ctx: WriteCtx, extId: string, sourceId?: string | null): Promise<string | null> {
  const db = getDb();
  for (const [kind, ext] of [['issue_uuid', sourceId], ['issue', extId]] as const) {
    if (!ext) continue;
    const mapped = await getExternalId(ctx.ws, ctx.src, kind, ext);
    if (mapped && (await db.prepare('SELECT id FROM track_issues_live WHERE id = ?').get(mapped))) return mapped;
  }
  return null;
}

/** Campos que salen de la fuente (los mismos al crear y al actualizar). */
async function issueFields(ctx: WriteCtx, issue: NormalizedIssue, projectId: string) {
  const labels = issue.labels.length ? await normalizeIssueLabels(ctx.ws, issue.labels.map((l) => ({ name: l.name, color: l.color ?? undefined }))) : [];
  const planId = issue.plan ? await ensurePlanRef(ctx, issue.plan, projectId) : null;
  return {
    statusId: await ensureStatus(ctx, projectId, statusFor(issue)),
    labels: JSON.stringify(labels),
    cycleId: issue.cycle ? await ensureCycle(ctx, projectId, issue.cycle) : null,
    milestoneId: issue.milestone ? await ensureMilestone(ctx, projectId, issue.milestone) : null,
    planId,
    planMilestoneId: planId && issue.planMilestone ? await ensurePlanMilestone(ctx, planId, issue.planMilestone.extId, issue.planMilestone.name) : null,
    assignee: matchMember(ctx.members, issue.assignee),
    description: issue.description ? JSON.stringify([{ type: 'text', text: await rehostUploads(ctx, issue.description) }]) : '[]',
  };
}

/** ¿Algún issue (o alias) del workspace del team ya usa ese identificador? */
async function identifierTaken(projectId: string, identifier: string): Promise<boolean> {
  const row = await getDb()
    .prepare(
      `SELECT 1 FROM track_projects t JOIN track_projects p ON (p.team_id = t.team_id OR (t.team_id IS NULL AND p.team_id IS NULL AND p.owner_id = t.owner_id))
       WHERE t.id = ? AND (EXISTS (SELECT 1 FROM track_issues i WHERE i.project_id = p.id AND UPPER(i.identifier) = ?)
         OR EXISTS (SELECT 1 FROM track_issue_aliases a WHERE a.project_id = p.id AND UPPER(a.identifier) = ?))
       LIMIT 1`,
    )
    .get(projectId, identifier, identifier);
  return !!row;
}

/**
 * El ID de la fuente para el issue nuevo (ENG-457), si el team tiene esa clave.
 * La numeración es de Linear mientras dure la mudanza: si un issue creado en
 * Track (no importado) ya tomó ese número, ese issue local pasa al siguiente
 * número libre (queda en el informe) y el ID de Linear sigue llevando al issue
 * de Linear, nunca al local.
 */
async function sourceIdentifier(ctx: WriteCtx, projectId: string, key: string | null | undefined): Promise<string | null> {
  const id = key?.trim().toUpperCase();
  const m = id ? /^([A-Z][A-Z0-9]*)-(\d+)$/.exec(id) : null;
  if (!m || Number(m[2]) < 1) return null;
  const db = getDb();
  const team = (await db.prepare('SELECT slug FROM track_projects WHERE id = ?').get(projectId)) as { slug: string } | undefined;
  if (!team || team.slug.toUpperCase() !== m[1]) return null;
  const wanted = `${m[1]}-${Number(m[2])}`;
  const holder = (await db.prepare('SELECT id FROM track_issues WHERE project_id = ? AND UPPER(identifier) = ?').get(projectId, wanted)) as { id: string } | undefined;
  if (holder) {
    const imported = await db
      .prepare("SELECT 1 FROM import_external_ids WHERE workspace_id = ? AND local_id = ? AND kind IN ('issue', 'issue_uuid') LIMIT 1")
      .get(ctx.ws, holder.id);
    if (imported) return null;
    const next = await nextIdentifier(projectId);
    await db.prepare('UPDATE track_issues SET identifier = ?, updated_at = updated_at WHERE id = ?').run(next, holder.id);
    if (ctx.report.renumbered.length < 200) ctx.report.renumbered.push({ from: wanted, to: next });
    return wanted;
  }
  // Un alias (ID viejo de un issue movido) no lo bloquea: el ID directo resuelve antes que un alias.
  return wanted;
}

async function upsertIssue(ctx: WriteCtx, issue: NormalizedIssue): Promise<void> {
  const db = getDb();
  const existing = await existingIssue(ctx, issue.extId, issue.sourceId);
  if (existing) {
    // Mismo issue con otro identificador (cambió de team en la fuente): se recuerdan los dos.
    await setExternalId(ctx.ws, ctx.src, 'issue', issue.extId, existing);
    const row = (await db.prepare('SELECT project_id, updated_at FROM track_issues_live WHERE id = ?').get(existing)) as { project_id: string; updated_at: string };
    if (issue.updatedAt && issue.updatedAt > row.updated_at) {
      const f = await issueFields(ctx, issue, row.project_id);
      await db
        .prepare(
          `UPDATE track_issues SET title = ?, description = ?, status_id = ?, priority = ?, assignee_id = ?, cycle_id = ?, estimate = ?,
             due_date = ?, labels = ?, milestone_id = COALESCE(?, milestone_id), plan_id = ?, plan_milestone_id = ?, archived_at = ?, triage = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          nfc(issue.title),
          nfc(f.description),
          f.statusId,
          issue.priority,
          f.assignee?.id ?? null,
          f.cycleId,
          issue.estimate ?? null,
          issue.dueDate ?? null,
          f.labels,
          f.milestoneId,
          f.planId,
          f.planMilestoneId,
          issue.archivedAt ?? null,
          issue.triage ? 1 : 0,
          issue.updatedAt,
          existing,
        );
      ctx.report.updated += 1;
    } else {
      ctx.report.skipped += 1;
      // Sin responsable porque la persona no era miembro: si ya se sumó, se asigna ahora.
      const assignee = matchMember(ctx.members, issue.assignee);
      if (assignee) await db.prepare('UPDATE track_issues SET assignee_id = ? WHERE id = ? AND assignee_id IS NULL').run(assignee.id, existing);
    }
    for (const c of issue.comments) await insertComment(ctx, existing, c);
    return;
  }

  const projectId = await ensureProject(ctx, issue.project);
  const f = await issueFields(ctx, issue, projectId);
  if (issue.assignee && !f.assignee) ctx.report.unassigned += 1;
  const creator = matchMember(ctx.members, issue.creator);
  const createdAt = issue.createdAt ?? new Date().toISOString();
  const updatedAt = issue.updatedAt && issue.updatedAt > createdAt ? issue.updatedAt : createdAt;
  const id = crypto.randomUUID();

  // El identificador de la fuente (ENG-457) si el team tiene esa clave y está libre:
  // branches, PRs y links viejos siguen apuntando al mismo issue. Los nuevos siguen después.
  let identifier = (await sourceIdentifier(ctx, projectId, issue.key)) ?? (await nextIdentifier(projectId));
  for (let attempt = 0; ; attempt++) {
    try {
      await db
        .prepare(
          `INSERT INTO track_issues (id, project_id, identifier, title, description, status_id, priority, assignee_id, creator_id, cycle_id, estimate,
             due_date, labels, source, triage, milestone_id, plan_id, plan_milestone_id, archived_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'import', ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          projectId,
          identifier,
          nfc(issue.title),
          nfc(f.description),
          f.statusId,
          issue.priority,
          f.assignee?.id ?? null,
          creator?.id ?? ctx.job.user_id,
          f.cycleId,
          issue.estimate ?? null,
          issue.dueDate ?? null,
          f.labels,
          issue.triage ? 1 : 0,
          f.milestoneId,
          f.planId,
          f.planMilestoneId,
          issue.archivedAt ?? null,
          createdAt,
          updatedAt,
        );
      break;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (attempt >= 5 || !msg.includes('UNIQUE')) throw err;
      identifier = await nextIdentifier(projectId);
    }
  }
  // Sin el mismo identificador (otra clave o número tomado): el de la fuente queda como alias y sigue resolviendo.
  const key = issue.key?.trim().toUpperCase();
  if (key && /^[A-Z][A-Z0-9]*-\d+$/.test(key) && key !== identifier.toUpperCase() && key.split('-')[0] === identifier.split('-')[0] && ctx.report.renumbered.length < 200) {
    ctx.report.renumbered.push({ from: key, to: identifier });
  }
  if (key && /^[A-Z][A-Z0-9]*-\d+$/.test(key) && key !== identifier.toUpperCase() && !(await identifierTaken(projectId, key))) {
    await db.prepare('INSERT OR IGNORE INTO track_issue_aliases (project_id, identifier, issue_id, created_at) VALUES (?, ?, ?, ?)').run(projectId, key, id, createdAt);
  }
  await insertActivity(id, creator?.id ?? ctx.job.user_id, 'created', { source: 'import', from: ctx.src, key: issue.key ?? null }, createdAt);
  await setExternalId(ctx.ws, ctx.src, 'issue', issue.extId, id);
  if (issue.sourceId) await setExternalId(ctx.ws, ctx.src, 'issue_uuid', issue.sourceId, id);
  ctx.report.issues += 1;
  for (const c of issue.comments) await insertComment(ctx, id, c);
}

const GITHUB_PR_RE = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/pull\/(\d+)/;

async function insertAttachment(ctx: WriteCtx, a: LinearAttachmentItem): Promise<void> {
  if (await getExternalId(ctx.ws, ctx.src, 'attachment', a.extId)) return;
  const issueId = await existingIssue(ctx, a.issueExtId);
  if (!issueId) return;
  const db = getDb();
  const pr = GITHUB_PR_RE.exec(a.url);
  if (pr) {
    const state = /merged/i.test(a.subtitle) ? 'merged' : /closed/i.test(a.subtitle) ? 'closed' : 'open';
    // closes = 0: un PR importado no mueve el issue (ya está en el estado que traía de Linear).
    await db
      .prepare(
        `INSERT OR IGNORE INTO track_issue_links (id, issue_id, kind, repo, ref, url, title, state, closes, created_at, updated_at)
         VALUES (?, ?, 'pr', ?, ?, ?, ?, ?, 0, datetime('now'), datetime('now'))`,
      )
      .run(crypto.randomUUID(), issueId, pr[1].toLowerCase(), pr[2], a.url, a.title.slice(0, 300), state);
  } else {
    const figma = /^https:\/\/(www\.)?figma\.com\//i.test(a.url);
    await upsertExternalRef({
      issueId,
      workspaceId: ctx.ws,
      provider: figma ? 'figma' : 'link',
      externalId: `linear:${a.extId}`,
      url: a.url,
      title: [a.title, a.subtitle].filter(Boolean).join(' · ') || a.url,
      meta: { source: 'linear', sourceType: a.sourceType },
    });
  }
  await setExternalId(ctx.ws, ctx.src, 'attachment', a.extId, issueId);
  ctx.report.attachments += 1;
}

async function insertRelation(ctx: WriteCtx, r: LinearRelationItem): Promise<void> {
  if (await getExternalId(ctx.ws, ctx.src, 'relation', r.extId)) return;
  const [from, to] = await Promise.all([existingIssue(ctx, r.issueExtId), existingIssue(ctx, r.relatedExtId)]);
  if (!from || !to || from === to) return;
  const db = getDb();
  const reverse = await db.prepare('SELECT 1 FROM track_issue_relations WHERE issue_id = ? AND related_issue_id = ?').get(to, from);
  if (!reverse) {
    const res = await db
      .prepare('INSERT OR IGNORE INTO track_issue_relations (id, issue_id, related_issue_id, type, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(crypto.randomUUID(), from, to, r.type, new Date().toISOString());
    if (res.changes) ctx.report.relations += 1;
  }
  await setExternalId(ctx.ws, ctx.src, 'relation', r.extId, from);
  // Linear: la fila queda unida a su relación, así la sincronización en vivo nota si se quita allá.
  if (ctx.src === 'linear') {
    const row = (await db
      .prepare('SELECT id FROM track_issue_relations WHERE (issue_id = ? AND related_issue_id = ?) OR (issue_id = ? AND related_issue_id = ?) LIMIT 1')
      .get(from, to, to, from)) as { id: string } | undefined;
    if (row) await setExternalId(ctx.ws, ctx.src, 'relation_row', r.extId, row.id);
  }
}

/** Id en Track de un project importado (por id externo), si sigue en el workspace del import. */
async function importedPlanId(ctx: WriteCtx, extId: string): Promise<string | null> {
  const id = ctx.plans.get(extId) ?? (await getExternalId(ctx.ws, ctx.src, 'plan', extId));
  if (!id) return null;
  const s = scopeWhere(scopeOf(ctx.job));
  const row = await getDb().prepare(`SELECT id FROM track_plans WHERE id = ? AND ${s.where}`).get(id, s.arg);
  return row ? id : null;
}

/** Id en Track de un milestone de project importado (por id externo), si es de ese project. */
async function importedPlanMilestoneId(ctx: WriteCtx, extId: string | null | undefined, planId: string): Promise<string | null> {
  if (!extId) return null;
  const id = await getExternalId(ctx.ws, ctx.src, 'plan_milestone', extId);
  if (!id) return null;
  return (await getDb().prepare('SELECT 1 FROM track_plan_milestones WHERE id = ? AND plan_id = ?').get(id, planId)) ? id : null;
}

/**
 * Dependencia entre projects de Linear → track_plan_dependencies, con las
 * mismas reglas que al sumarla a mano (lib/track-plan-dependencies): ni
 * repetida (en cualquier sentido) ni cerrando un ciclo, y anclada al mismo
 * milestone que en Linear. Va en el historial de los dos projects solo si la
 * crea este import.
 */
async function insertPlanDependency(ctx: WriteCtx, d: LinearPlanDependencyItem): Promise<void> {
  if (await getExternalId(ctx.ws, ctx.src, 'plan_dependency', d.extId)) return;
  const [blocker, blocked] = await Promise.all([importedPlanId(ctx, d.blockerExtId), importedPlanId(ctx, d.blockedExtId)]);
  if (!blocker || !blocked || blocker === blocked) return;
  const db = getDb();
  const a = scopeWhere(scopeOf(ctx.job), 'a');
  const b = scopeWhere(scopeOf(ctx.job), 'b');
  const edges = (await db
    .prepare(
      `SELECT d.blocker_id, d.blocked_id FROM track_plan_dependencies d
       JOIN track_plans a ON a.id = d.blocker_id JOIN track_plans b ON b.id = d.blocked_id
       WHERE ${a.where} AND ${b.where}`,
    )
    .all(a.arg, b.arg)) as PlanDependencyEdge[];
  const exists = edges.some((e) => (e.blocker_id === blocker && e.blocked_id === blocked) || (e.blocker_id === blocked && e.blocked_id === blocker));
  if (!exists && !wouldCycle(edges, blocker, blocked)) {
    // Anclada a un milestone en Linear: al mismo milestone importado (si es de ese project; si no, el project entero).
    const [blockerMs, blockedMs] = await Promise.all([
      importedPlanMilestoneId(ctx, d.blockerMilestoneExtId, blocker),
      importedPlanMilestoneId(ctx, d.blockedMilestoneExtId, blocked),
    ]);
    const res = await db
      .prepare(
        'INSERT OR IGNORE INTO track_plan_dependencies (blocker_id, blocked_id, created_by, created_at, blocker_milestone_id, blocked_milestone_id) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(blocker, blocked, ctx.job.user_id, d.createdAt ?? new Date().toISOString(), blockerMs, blockedMs);
    if (res.changes) {
      ctx.report.planDependencies += 1;
      const names = new Map(
        ((await db.prepare('SELECT id, name FROM track_plans WHERE id IN (?, ?)').all(blocker, blocked)) as Array<{ id: string; name: string }>).map((r) => [r.id, r.name]),
      );
      await logEvent(blocked, ctx.job.user_id, 'dependency_added', { type: 'blocked_by', name: names.get(blocker) ?? '' });
      await logEvent(blocker, ctx.job.user_id, 'dependency_added', { type: 'blocking', name: names.get(blocked) ?? '' });
    }
  }
  // Repetida o con ciclo: queda anotada igual, así reimportar no la vuelve a evaluar.
  await setExternalId(ctx.ws, ctx.src, 'plan_dependency', d.extId, blocker);
}

/** Initiative de Linear → initiative de Track con sus projects (por id externo o por nombre). */
async function ensureInitiative(ctx: WriteCtx, it: LinearInitiativeItem): Promise<void> {
  const db = getDb();
  const scope = scopeOf(ctx.job);
  const planIds: string[] = [];
  for (const ext of it.planExtIds) {
    const id = ctx.plans.get(ext) ?? (await getExternalId(ctx.ws, ctx.src, 'plan', ext));
    if (id && !planIds.includes(id)) planIds.push(id);
  }
  let id = await getExternalId(ctx.ws, ctx.src, 'initiative', it.extId);
  if (id && !(await db.prepare('SELECT 1 FROM track_initiatives WHERE id = ?').get(id))) id = null;
  if (!id) {
    const byName = (await db
      .prepare(
        scope.teamId
          ? 'SELECT id FROM track_initiatives WHERE team_id = ? AND lower(name) = lower(?) LIMIT 1'
          : 'SELECT id FROM track_initiatives WHERE team_id IS NULL AND owner_id = ? AND lower(name) = lower(?) LIMIT 1',
      )
      .get(scope.teamId ?? scope.ownerId, it.name)) as { id: string } | undefined;
    id = byName?.id ?? null;
  }
  if (!id) {
    const created = await createInitiative(scope, ctx.job.user_id, {
      name: it.name,
      description: it.description,
      status: it.status,
      leadId: matchMember(ctx.members, it.owner)?.id ?? null,
      targetDate: it.targetDate,
      planIds,
    }, { events: false });
    id = created.id;
    ctx.report.initiativesCreated += 1;
  } else {
    const row = (await db.prepare('SELECT updated_at FROM track_initiatives WHERE id = ?').get(id)) as { updated_at: string };
    if (it.updatedAt && it.updatedAt > row.updated_at) {
      await db
        .prepare('UPDATE track_initiatives SET name = ?, description = ?, status = ?, target_date = ?, updated_at = ? WHERE id = ?')
        .run(it.name, it.description, it.status, it.targetDate, it.updatedAt, id);
    }
    for (const pid of planIds) await db.prepare('INSERT OR IGNORE INTO track_initiative_plans (initiative_id, plan_id) VALUES (?, ?)').run(id, pid);
  }
  await setExternalId(ctx.ws, ctx.src, 'initiative', it.extId, id);
}

/**
 * Documento de Linear → página de Docs del workspace (user_id = el workspace,
 * como el resto de las apps), con sus imágenes copiadas, en los documentos
 * del project o la iniciativa al que pertenece. Reimportar actualiza si cambió.
 */
async function ensureDocument(ctx: WriteCtx, doc: LinearDocumentItem): Promise<void> {
  const db = getDb();
  const content = stringifyBlocks(markdownToBlocks(await rehostUploads(ctx, doc.markdown), { sanitize: sanitizeDocsHtml }));
  let id = await getExternalId(ctx.ws, ctx.src, 'document', doc.extId);
  const row = id
    ? ((await db.prepare('SELECT id, updated_at FROM docs_pages WHERE id = ? AND user_id = ?').get(id, ctx.job.workspace_id)) as { id: string; updated_at: string } | undefined)
    : undefined;
  const now = new Date().toISOString();
  if (row) {
    if (doc.updatedAt && doc.updatedAt > row.updated_at) {
      await db.prepare('UPDATE docs_pages SET title = ?, content = ?, updated_at = ? WHERE id = ?').run(doc.title, content, doc.updatedAt, row.id);
      ctx.report.documents += 1;
    }
  } else {
    id = crypto.randomUUID();
    await db
      .prepare('INSERT INTO docs_pages (id, user_id, parent_id, title, icon, content, teamspace_id, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?, NULL, ?, ?)')
      .run(id, ctx.job.workspace_id, doc.title, doc.icon, content, doc.createdAt ?? now, doc.updatedAt ?? doc.createdAt ?? now);
    await setExternalId(ctx.ws, ctx.src, 'document', doc.extId, id);
    ctx.report.documents += 1;
  }
  if (!id) return;
  // En la lista de documentos de su project o iniciativa (lib/track-documents).
  if (doc.planExtId) {
    const planId = ctx.plans.get(doc.planExtId) ?? (await getExternalId(ctx.ws, ctx.src, 'plan', doc.planExtId));
    if (planId && (await db.prepare('SELECT 1 FROM track_plans WHERE id = ?').get(planId))) await linkImportedDocument('plan', planId, id, ctx.job.workspace_id);
  }
  if (doc.initiativeExtId) {
    const iniId = await getExternalId(ctx.ws, ctx.src, 'initiative', doc.initiativeExtId);
    if (iniId && (await db.prepare('SELECT 1 FROM track_initiatives WHERE id = ?').get(iniId))) await linkImportedDocument('initiative', iniId, id, ctx.job.workspace_id);
  }
}

// ---------- Labels y vistas guardadas de Linear ----------

/** Label de Linear → label del workspace (por nombre: el que ya existe se reusa). */
async function ensureLabel(ctx: WriteCtx, l: LinearLabelItem): Promise<void> {
  const db = getDb();
  const find = async () =>
    ((await db.prepare('SELECT id FROM track_labels WHERE workspace_id = ? AND lower(name) = lower(?) LIMIT 1').get(ctx.ws, l.name)) as { id: string } | undefined)?.id ?? null;
  let id = await find();
  if (!id) {
    await createLabel(ctx.ws, { name: l.name, color: l.color ?? undefined });
    id = await find();
  }
  if (id) await setExternalId(ctx.ws, ctx.src, 'label', l.extId, id);
}

interface LinearRefs {
  users: Map<string, string>;
  states: Map<string, { teamExtId: string; name: string }>;
  /** Id o clave del team de Linear → su id externo. */
  teams: Map<string, string>;
  cycles: Map<string, { teamExtId: string; extId: string }>;
  teamExtIds: string[];
}

/** Lo que el import leyó de Linear con sus ids (personas, teams con sus estados, cycles), para traducir los filtros de las vistas. */
async function linearRefs(ctx: WriteCtx): Promise<LinearRefs> {
  if (ctx.linearRefs) return ctx.linearRefs;
  const refs: LinearRefs = { users: new Map(), states: new Map(), teams: new Map(), cycles: new Map(), teamExtIds: [] };
  for (const item of await listImportItemsOfKinds(ctx.job.id, ['user', 'team', 'cycle'])) {
    if (item.kind === 'user') {
      const u = item.data as unknown as LinearUserItem;
      if (u.extId && u.email) refs.users.set(u.extId, u.email);
    } else if (item.kind === 'team') {
      const t = item.data as unknown as LinearTeamItem;
      refs.teamExtIds.push(t.extId);
      if (t.linearId) refs.teams.set(t.linearId, t.extId);
      if (t.key) refs.teams.set(t.key, t.extId);
      for (const st of t.states) if (st.linearId && !st.triage) refs.states.set(st.linearId, { teamExtId: t.extId, name: st.name });
    } else if (item.kind === 'cycle') {
      const c = item.data as unknown as LinearCycleItem;
      if (c.linearId) refs.cycles.set(c.linearId, { teamExtId: c.teamExtId, extId: c.extId });
    }
  }
  ctx.linearRefs = refs;
  return refs;
}

/** Team de Track de un team de Linear (o el team destino si se importó a uno existente). */
async function trackTeamFor(ctx: WriteCtx, teamExtId: string): Promise<string | null> {
  const target = targetOf(ctx.job);
  if (target !== 'new') return target;
  return ctx.projects.get(teamExtId) ?? (await mappedProject(ctx, teamExtId));
}

async function statusesOf(ctx: WriteCtx, projectId: string): Promise<TrackStatusRow[]> {
  let list = ctx.statuses.get(projectId);
  if (!list) {
    list = await listStatuses(projectId);
    ctx.statuses.set(projectId, list);
  }
  return list;
}

/** Strings del filtro de Linear (ids de estados, personas, labels, projects, cycles): se resuelven antes de traducir. */
function filterStrings(value: unknown, out = new Set<string>()): Set<string> {
  if (typeof value === 'string' && value.length <= 80) out.add(value);
  else if (Array.isArray(value)) for (const v of value) filterStrings(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) filterStrings(v, out);
  return out;
}

/**
 * Vista guardada de Linear → vista de Track: la de un team va a las vistas de
 * ese team (personal o compartida con el team) y la del workspace a las de
 * Issues (personal o compartida con el workspace). Es de quien la creó en
 * Linear si es miembro; si no, de quien importa. Reimportar la actualiza si
 * cambió en Linear después.
 */
async function ensureView(ctx: WriteCtx, view: LinearViewItem): Promise<void> {
  const db = getDb();
  const refs = await linearRefs(ctx);
  const owner = matchMember(ctx.members, view.owner);
  const ownerId = owner?.id ?? ctx.job.user_id;
  const teamId = view.teamExtId ? await trackTeamFor(ctx, view.teamExtId) : null;
  if (view.teamExtId && !teamId) return;

  // Teams de Linear → teams de Track (los estados y el filtro por team).
  const trackTeam = new Map<string, string | null>();
  for (const ext of new Set([...refs.teamExtIds, ...refs.teams.values(), ...[...refs.states.values()].map((s) => s.teamExtId)])) {
    trackTeam.set(ext, await trackTeamFor(ctx, ext));
  }
  // Statuses en juego: los del team de la vista o los de todos los teams importados.
  const scopeTeams = teamId ? [teamId] : [...new Set([...trackTeam.values()].filter((x): x is string => !!x))];
  const statusRows = new Map<string, TrackStatusRow[]>();
  for (const id of scopeTeams) statusRows.set(id, await statusesOf(ctx, id));
  const allStatuses = new Map<string, TrackStatusRow[]>();
  for (const id of new Set([...trackTeam.values()].filter((x): x is string => !!x))) allStatuses.set(id, await statusesOf(ctx, id));

  const plans = new Map<string, string | null>();
  const labels = new Map<string, string | null>();
  const cycles = new Map<string, string | null>();
  for (const id of filterStrings(view.filterData)) {
    plans.set(id, ctx.plans.get(id) ?? (await getExternalId(ctx.ws, ctx.src, 'plan', id)));
    labels.set(id, await getExternalId(ctx.ws, ctx.src, 'label', id));
    const c = refs.cycles.get(id);
    const cTeam = c ? trackTeam.get(c.teamExtId) : null;
    cycles.set(id, c && cTeam ? await getExternalId(ctx.ws, ctx.src, 'cycle', `${cTeam}:${c.extId}`) : null);
  }
  const labelNames = new Map<string, string>();
  for (const l of (await db.prepare('SELECT id, name FROM track_labels WHERE workspace_id = ?').all(ctx.ws)) as Array<{ id: string; name: string }>) {
    labelNames.set(l.name.toLowerCase(), l.id);
  }
  const memberByEmail = (email: string) => ctx.members.find((m) => m.email.toLowerCase() === email.toLowerCase())?.id ?? null;

  const resolver: LinearViewResolver = {
    statuses({ ids: stateIds, types, names }) {
      const out: string[] = [];
      for (const sid of stateIds ?? []) {
        const st = refs.states.get(sid);
        const tid = st ? trackTeam.get(st.teamExtId) : null;
        const found = st && tid ? (allStatuses.get(tid) ?? []).find((x) => x.name.toLowerCase() === st.name.toLowerCase()) : undefined;
        if (found) out.push(found.id);
      }
      for (const type of types ?? []) {
        const cat = linearTypeCategory(type);
        if (cat) for (const rows of statusRows.values()) out.push(...rows.filter((x) => x.category === cat).map((x) => x.id));
      }
      for (const name of names ?? []) {
        for (const rows of statusRows.values()) out.push(...rows.filter((x) => x.name.toLowerCase() === name.toLowerCase()).map((x) => x.id));
      }
      return [...new Set(out)];
    },
    user: (id) => {
      const email = refs.users.get(id);
      return email ? memberByEmail(email) : null;
    },
    userByEmail: memberByEmail,
    me: view.shared ? null : (owner?.id ?? null),
    label: (id) => labels.get(id) ?? null,
    labelByName: (name) => labelNames.get(name.toLowerCase()) ?? null,
    plan: (id) => plans.get(id) ?? null,
    cycle: (id) => cycles.get(id) ?? null,
    team: (idOrKey) => {
      const ext = refs.teams.get(idOrKey);
      return ext ? (trackTeam.get(ext) ?? null) : null;
    },
  };

  const converted = convertLinearFilter(view.filterData, resolver);
  const filters = JSON.stringify(linearViewFilters(view, converted, teamId ? 'team' : 'workspace'));
  const viewType = linearLayout(view.layout);
  const sort = linearOrdering(view.ordering);
  const table = teamId ? 'track_issue_views' : 'track_list_views';

  const mapped = await getExternalId(ctx.ws, ctx.src, 'view', view.extId);
  const row = mapped ? ((await db.prepare(`SELECT id, updated_at FROM ${table} WHERE id = ?`).get(mapped)) as { id: string; updated_at: string } | undefined) : undefined;
  if (row) {
    if (!view.updatedAt || view.updatedAt <= row.updated_at) return;
    await db
      .prepare(`UPDATE ${table} SET name = ?, view_type = ?, filters = ?, sort = ?, shared = ?, updated_at = ? WHERE id = ?`)
      .run(view.name, viewType, filters, sort, view.shared ? 1 : 0, view.updatedAt, row.id);
  } else {
    const id = crypto.randomUUID();
    const at = view.updatedAt ?? new Date().toISOString();
    if (teamId) {
      await db
        .prepare(
          `INSERT INTO track_issue_views (id, project_id, user_id, name, view_type, filters, sort, columns, is_default, shared, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, ?)`,
        )
        .run(id, teamId, ownerId, view.name, viewType, filters, sort, view.shared ? 1 : 0, at, at);
    } else {
      // Como las de la lista Issues (lib/track-list-views): scope = la clave de Track de siempre, workspace = con quién se comparte.
      const workspaceId = ctx.job.team_id ?? (await ensureWorkspace(ctx.job.workspace_id)).id;
      await db
        .prepare(
          `INSERT INTO track_list_views (id, user_id, scope_id, workspace_id, list_key, name, view_type, filters, sort, shared, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'workspace-issues', ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, ownerId, ctx.job.team_id ?? '', workspaceId || null, view.name, viewType, filters, sort, view.shared && workspaceId ? 1 : 0, at, at);
    }
    await setExternalId(ctx.ws, ctx.src, 'view', view.extId, id);
  }
  ctx.report.views += 1;
  if (converted.dropped > 0) ctx.report.viewsPartial += 1;
}

/**
 * Plantilla de issue de Linear → plantilla de Track (con sus sub-issues): la
 * de un team va a ese team; la del workspace, a cada team importado (o al
 * team destino). El estado se busca por nombre en el team, la persona por su
 * email y los labels por los ya importados; lo que no se encuentra queda sin
 * poner. Reimportar la actualiza si cambió en Linear después.
 */
async function ensureTemplate(ctx: WriteCtx, tpl: LinearTemplateItem): Promise<void> {
  const refs = await linearRefs(ctx);
  const projectIds = new Set<string>();
  for (const ext of tpl.teamExtId ? [tpl.teamExtId] : refs.teamExtIds) {
    const id = await trackTeamFor(ctx, ext);
    if (id) projectIds.add(id);
  }
  const memberOf = (linearId: string | null) => {
    const email = linearId ? refs.users.get(linearId) : null;
    return email ? (ctx.members.find((m) => m.email.toLowerCase() === email.toLowerCase())?.id ?? null) : null;
  };
  const labels: Array<{ id: string }> = [];
  for (const extId of tpl.labelLinearIds) {
    const id = await getExternalId(ctx.ws, ctx.src, 'label', extId);
    if (id) labels.push({ id });
  }
  const priority = (p: LinearTemplateItem['priority']) => (p === 'none' ? null : p);

  for (const projectId of projectIds) {
    const project = await getProject(projectId);
    if (!project) continue;
    const statuses = await statusesOf(ctx, projectId);
    // Los estados de Linear pasan por nombre al team de Track (el de la plantilla y el de cada sub-issue).
    const statusOf = (linearId: string | null) => {
      const st = linearId ? refs.states.get(linearId) : undefined;
      return st ? (statuses.find((s) => s.name.toLowerCase() === st.name.toLowerCase())?.id ?? null) : null;
    };
    const statusId = statusOf(tpl.stateLinearId);
    const payload = {
      name: tpl.name,
      title: tpl.title,
      description: tpl.description,
      statusId,
      priority: priority(tpl.priority),
      assigneeId: memberOf(tpl.assigneeLinearId),
      estimate: tpl.estimate,
      labels,
      subIssues: tpl.subIssues.map((s) => ({
        title: s.title,
        description: s.description || undefined,
        statusId: statusOf(s.stateLinearId),
        priority: priority(s.priority),
        assigneeId: memberOf(s.assigneeLinearId),
        estimate: s.estimate,
      })),
    };
    const key = `${projectId}:${tpl.extId}`;
    const mapped = await getExternalId(ctx.ws, ctx.src, 'template', key);
    const row = mapped ? await getTemplate(mapped) : undefined;
    let id: string;
    if (row && row.project_id === projectId) {
      // Editada en Track después del import (o sin cambios en Linear): se respeta.
      if (!tpl.updatedAt || tpl.updatedAt <= row.updated_at) continue;
      await updateTemplate(project, row.id, payload);
      id = row.id;
    } else {
      id = (await createTemplate(project, payload)).id;
      await setExternalId(ctx.ws, ctx.src, 'template', key, id);
    }
    // Con la fecha de Linear: la próxima corrida la actualiza solo si cambió allá después.
    if (tpl.updatedAt) await getDb().prepare('UPDATE track_issue_templates SET updated_at = ? WHERE id = ?').run(tpl.updatedAt, id);
    ctx.report.templates += 1;
  }
}

async function insertCycleItem(ctx: WriteCtx, c: LinearCycleItem): Promise<void> {
  const projectId = await mappedProject(ctx, c.teamExtId);
  if (projectId) await ensureCycle(ctx, projectId, c);
}

export const TRACK_WRITE_STAGES = ['issues', 'parents'] as const;

/**
 * Una tanda de una etapa: 'issues' crea (en el orden de lectura) teams,
 * projects, cycles, issues, comentarios, adjuntos y relaciones; 'parents'
 * engancha cada sub-issue con su padre (el padre puede venir después en la
 * fuente, por eso va en una pasada aparte).
 */
export async function trackWriteStep(job: ImportJob, stage: string, items: StagedItem[], report: TrackImportReport): Promise<void> {
  // Reportes de jobs viejos (antes de projects, relaciones y adjuntos).
  for (const [k, v] of Object.entries(emptyTrackReport())) if (report[k] === undefined) report[k] = v;
  const ctx: WriteCtx = {
    job,
    ws: trackImportWorkspace(job),
    src: externalSource(job.source),
    members: await listMembers(job),
    projects: new Map(),
    statuses: new Map(),
    cycles: new Map(),
    milestones: new Map(),
    plans: new Map(),
    report,
  };
  if (stage === 'issues') {
    for (const item of items) {
      switch (item.kind) {
        case 'team':
          await ensureTeam(ctx, item.data as unknown as LinearTeamItem);
          break;
        case 'plan':
          await ensurePlan(ctx, item.data as unknown as LinearPlanItem);
          break;
        case 'document':
          await ensureDocument(ctx, item.data as unknown as LinearDocumentItem);
          break;
        case 'initiative':
          await ensureInitiative(ctx, item.data as unknown as LinearInitiativeItem);
          break;
        case 'cycle':
          await insertCycleItem(ctx, item.data as unknown as LinearCycleItem);
          break;
        case 'issue':
          await upsertIssue(ctx, item.data as unknown as NormalizedIssue);
          break;
        case 'comment': {
          const { issueExtId, comment } = item.data as unknown as { issueExtId: string; comment: NormalizedComment };
          const issueId = await existingIssue(ctx, issueExtId);
          if (issueId) await insertComment(ctx, issueId, comment);
          break;
        }
        case 'attachment':
          await insertAttachment(ctx, item.data as unknown as LinearAttachmentItem);
          break;
        case 'relation':
          await insertRelation(ctx, item.data as unknown as LinearRelationItem);
          break;
        case 'plan_dependency':
          await insertPlanDependency(ctx, item.data as unknown as LinearPlanDependencyItem);
          break;
        case 'label':
          await ensureLabel(ctx, item.data as unknown as LinearLabelItem);
          break;
        case 'view':
          await ensureView(ctx, item.data as unknown as LinearViewItem);
          break;
        case 'template':
          await ensureTemplate(ctx, item.data as unknown as LinearTemplateItem);
          break;
        default:
          break;
      }
    }
    return;
  }
  if (stage === 'parents') {
    const withParent = items.filter((i) => i.kind === 'issue' && (i.data as unknown as NormalizedIssue).parentExtId);
    for (const item of withParent) {
      const issue = item.data as unknown as NormalizedIssue;
      const [child, parent] = await Promise.all([existingIssue(ctx, issue.extId, issue.sourceId), existingIssue(ctx, issue.parentExtId!)]);
      if (!child || !parent || child === parent) continue;
      const res = await getDb()
        .prepare('UPDATE track_issues SET parent_id = ? WHERE id = ? AND (parent_id IS NULL OR parent_id != ?)')
        .run(parent, child, parent);
      if (res.changes) report.parents += 1;
    }
  }
}
