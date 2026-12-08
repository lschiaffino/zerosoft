/**
 * Track — borradores de issues en el servidor, como Linear: cada persona tiene
 * su lista por workspace y la ve desde cualquier dispositivo. El composer
 * guarda o actualiza uno al cerrarse con algo escrito y lo borra al crear el
 * issue o al descartarlo; desde un issue se puede guardar una copia como
 * borrador. Solo quien lo escribió lo lee, lo cambia o lo borra.
 *
 * `data` es el estado del composer (components/track/QuickIssueModal): se
 * guarda tal cual, acotado a los campos conocidos.
 */
import { getDb } from './db';
import type { TrackIssueWithStatus } from './track-data';

/** Tope de borradores por persona y workspace: al pasarlo se van los más viejos. */
export const MAX_DRAFTS = 100;
const MAX_TEXT = 100_000;

export interface IssueDraftData {
  projectId: string;
  parentId: string | null;
  title: string;
  description: string;
  statusId: string;
  priority: string;
  assigneeId: string;
  dueDate: string;
  startDate: string;
  cycleId: string;
  milestoneId: string;
  estimate: number | null;
  labels: Array<{ id: string; name: string; color: string }>;
  planId: string;
  planName: string;
  triage?: boolean;
  parentLabel: string;
}

export interface TrackIssueDraft {
  id: string;
  title: string;
  projectId: string | null;
  data: IssueDraftData;
  createdAt: string;
  updatedAt: string;
}

const PRIORITIES = ['urgent', 'high', 'medium', 'low', 'none'];

function str(v: unknown, max = 200): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

/** Normaliza lo que manda el composer (o un borrador viejo) a los campos conocidos. */
export function cleanDraftData(raw: unknown): IssueDraftData {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const labels = Array.isArray(r.labels)
    ? r.labels
        .filter((l): l is { id: string; name?: unknown; color?: unknown } => Boolean(l) && typeof (l as { id?: unknown }).id === 'string')
        .slice(0, 50)
        .map((l) => ({ id: l.id.slice(0, 80), name: str(l.name), color: str(l.color, 20) }))
    : [];
  const estimate = typeof r.estimate === 'number' && Number.isFinite(r.estimate) ? r.estimate : null;
  return {
    projectId: str(r.projectId, 80),
    parentId: typeof r.parentId === 'string' && r.parentId ? r.parentId.slice(0, 80) : null,
    title: str(r.title, 500),
    description: str(r.description, MAX_TEXT),
    statusId: str(r.statusId, 80),
    priority: PRIORITIES.includes(r.priority as string) ? (r.priority as string) : 'none',
    assigneeId: str(r.assigneeId, 80),
    dueDate: str(r.dueDate, 10),
    startDate: str(r.startDate, 10),
    cycleId: str(r.cycleId, 80),
    milestoneId: str(r.milestoneId, 80),
    estimate,
    labels,
    planId: str(r.planId, 80),
    planName: str(r.planName),
    ...(r.triage === true ? { triage: true } : {}),
    parentLabel: str(r.parentLabel, 80),
  };
}

/** ¿Tiene algo escrito? (un borrador vacío no se guarda). */
export function draftHasContent(d: Pick<IssueDraftData, 'title' | 'description'>): boolean {
  return Boolean(d.title.trim() || d.description.trim());
}

interface DraftRow {
  id: string;
  title: string;
  project_id: string | null;
  data: string;
  created_at: string;
  updated_at: string;
}

function toDraft(row: DraftRow): TrackIssueDraft {
  let data: unknown = {};
  try {
    data = JSON.parse(row.data);
  } catch {
    data = {};
  }
  return { id: row.id, title: row.title, projectId: row.project_id, data: cleanDraftData(data), createdAt: row.created_at, updatedAt: row.updated_at };
}

/** Los borradores de la persona en este workspace, del más reciente. */
/**
 * Workspace de los borradores: la ficha activa (user.workspace.id), o el equipo
 * de antes de 128. No user.team.id solo: es null en los workspaces nuevos y
 * juntaría los borradores de todos ellos.
 */
export function draftScope(user: { workspace?: { id: string } | null; team?: { id: string } | null }): string {
  return user.workspace?.id ?? user.team?.id ?? '';
}

export async function listDrafts(userId: string, scopeId: string): Promise<TrackIssueDraft[]> {
  const rows = (await getDb()
    .prepare('SELECT id, title, project_id, data, created_at, updated_at FROM track_issue_drafts WHERE user_id = ? AND scope_id = ? ORDER BY updated_at DESC, id DESC LIMIT ?')
    .all(userId, scopeId, MAX_DRAFTS)) as DraftRow[];
  return rows.map(toDraft);
}

export async function getDraft(id: string, userId: string): Promise<TrackIssueDraft | undefined> {
  const row = (await getDb()
    .prepare('SELECT id, title, project_id, data, created_at, updated_at FROM track_issue_drafts WHERE id = ? AND user_id = ?')
    .get(id, userId)) as DraftRow | undefined;
  return row ? toDraft(row) : undefined;
}

/**
 * Guarda un borrador: con `id` de uno propio lo actualiza; sin id (o con uno
 * que no es suyo) crea otro. Devuelve el borrador guardado.
 */
export async function saveDraft(userId: string, scopeId: string, raw: unknown, id?: string | null): Promise<TrackIssueDraft> {
  const data = cleanDraftData(raw);
  const db = getDb();
  const now = new Date().toISOString();
  const json = JSON.stringify(data);
  if (id) {
    const res = await db
      .prepare('UPDATE track_issue_drafts SET title = ?, project_id = ?, data = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(data.title, data.projectId || null, json, now, id, userId);
    if (res.changes > 0) return (await getDraft(id, userId))!;
  }
  const newId = crypto.randomUUID();
  await db
    .prepare('INSERT INTO track_issue_drafts (id, user_id, scope_id, project_id, title, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(newId, userId, scopeId, data.projectId || null, data.title, json, now, now);
  // Tope por persona y workspace: los más viejos se van.
  await db
    .prepare(
      `DELETE FROM track_issue_drafts WHERE user_id = ? AND scope_id = ? AND id NOT IN (
         SELECT id FROM track_issue_drafts WHERE user_id = ? AND scope_id = ? ORDER BY updated_at DESC, id DESC LIMIT ?
       )`,
    )
    .run(userId, scopeId, userId, scopeId, MAX_DRAFTS);
  return (await getDraft(newId, userId))!;
}

export async function deleteDraft(id: string, userId: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM track_issue_drafts WHERE id = ? AND user_id = ?').run(id, userId);
  return res.changes > 0;
}

/** Texto plano de la descripción de un issue (bloques `{ type, text }` en JSON, o texto viejo). */
export function descriptionText(raw: string | null | undefined): string {
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((b) => (b && typeof b === 'object' && typeof (b as { text?: unknown }).text === 'string' ? (b as { text: string }).text : ''))
        .filter(Boolean)
        .join('\n\n');
    }
    return typeof parsed === 'string' ? parsed : '';
  } catch {
    return raw;
  }
}

/** Copia de un issue como borrador (Linear: "Save as draft"): mismo team y propiedades, sin padre. */
export function draftDataFromIssue(issue: TrackIssueWithStatus): IssueDraftData {
  let labels: unknown = [];
  try {
    labels = JSON.parse(issue.labels || '[]');
  } catch {
    labels = [];
  }
  const plan = issue as TrackIssueWithStatus & { plan_name?: string | null };
  return cleanDraftData({
    projectId: issue.project_id,
    parentId: null,
    title: issue.title,
    description: descriptionText(issue.description),
    statusId: issue.status_id ?? '',
    priority: issue.priority,
    assigneeId: issue.assignee_id ?? '',
    dueDate: issue.due_date ?? '',
    startDate: issue.start_date ?? '',
    cycleId: issue.cycle_id ?? '',
    milestoneId: issue.milestone_id ?? '',
    estimate: issue.estimate ?? null,
    labels,
    planId: issue.plan_id ?? '',
    planName: plan.plan_name ?? '',
    parentLabel: '',
  });
}
