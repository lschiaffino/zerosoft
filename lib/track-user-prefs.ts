/**
 * Preferencias de Track de cada persona, como Preferences › Automations and
 * workflows de Linear (Ajustes de Track › Preferencias). Son de la persona
 * real (realUserId), no del workspace, y todas arrancan apagadas:
 * - assignNewToMe: el composer de issues arranca con la persona asignada;
 * - branchCopyStart: copiar el nombre de la rama de git pasa el issue al
 *   primer estado en curso de su team (solo desde backlog, por hacer o triage);
 * - branchCopyAssign: copiar la rama se lo asigna si no tenía a nadie;
 * - startAssignsMe: pasar a en curso un issue sin asignar se lo asigna a quien
 *   lo mueve.
 */
import { getDb } from './db';
import { getIssue, getStatus, listProjectMembers, updateIssue, type TrackIssueWithStatus } from './track-data';
import { parseTrackHome, type TrackHome, type TrackHomeView } from './track-home';

/** Solo se asigna a quien es miembro del team del issue (como al asignar a mano). */
async function isMember(projectId: string, ownerId: string, personId: string): Promise<boolean> {
  return (await listProjectMembers(projectId, ownerId)).some((m) => m.id === personId);
}

export interface TrackUserPrefs {
  assignNewToMe: boolean;
  branchCopyStart: boolean;
  branchCopyAssign: boolean;
  startAssignsMe: boolean;
}

export const DEFAULT_TRACK_USER_PREFS: TrackUserPrefs = {
  assignNewToMe: false,
  branchCopyStart: false,
  branchCopyAssign: false,
  startAssignsMe: false,
};

const COLUMNS: Record<keyof TrackUserPrefs, string> = {
  assignNewToMe: 'assign_new_to_me',
  branchCopyStart: 'branch_copy_start',
  branchCopyAssign: 'branch_copy_assign',
  startAssignsMe: 'start_assigns_me',
};

type Row = { assign_new_to_me: number; branch_copy_start: number; branch_copy_assign: number; start_assigns_me: number };

/** En qué vista abre Track para la persona (lib/track-home.ts); sin fila, el resumen. Una lectura. */
export async function getTrackHome(userId: string): Promise<TrackHome> {
  const row = (await getDb().prepare('SELECT home_view, home_target FROM track_user_prefs WHERE user_id = ?').get(userId)) as
    | { home_view: string; home_target: string | null }
    | undefined;
  return parseTrackHome(row?.home_view, row?.home_target);
}

/** Guarda la vista de entrada y su destino; las demás preferencias quedan como estaban (o apagadas si no había fila). */
export async function setTrackHome(userId: string, home: TrackHome, now = new Date()): Promise<TrackHome> {
  const clean = parseTrackHome(home.view, home.target);
  await getDb()
    .prepare(
      `INSERT INTO track_user_prefs (user_id, home_view, home_target, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET home_view = excluded.home_view, home_target = excluded.home_target, updated_at = excluded.updated_at`,
    )
    .run(userId, clean.view, clean.target, now.toISOString());
  return clean;
}

function prefsOf(row: Row | undefined): TrackUserPrefs {
  if (!row) return { ...DEFAULT_TRACK_USER_PREFS };
  return {
    assignNewToMe: row.assign_new_to_me === 1,
    branchCopyStart: row.branch_copy_start === 1,
    branchCopyAssign: row.branch_copy_assign === 1,
    startAssignsMe: row.start_assigns_me === 1,
  };
}

export async function getTrackUserPrefs(userId: string): Promise<TrackUserPrefs> {
  const row = (await getDb()
    .prepare('SELECT assign_new_to_me, branch_copy_start, branch_copy_assign, start_assigns_me FROM track_user_prefs WHERE user_id = ?')
    .get(userId)) as Row | undefined;
  return prefsOf(row);
}

/** Las preferencias y la vista de entrada en una sola lectura (lo que pide el navegador al cargar Track). */
export async function getTrackPrefsState(userId: string): Promise<{ prefs: TrackUserPrefs; homeView: TrackHomeView; homeTarget: string | null }> {
  const row = (await getDb()
    .prepare('SELECT assign_new_to_me, branch_copy_start, branch_copy_assign, start_assigns_me, home_view, home_target FROM track_user_prefs WHERE user_id = ?')
    .get(userId)) as (Row & { home_view: string; home_target: string | null }) | undefined;
  const home = parseTrackHome(row?.home_view, row?.home_target);
  return { prefs: prefsOf(row), homeView: home.view, homeTarget: home.target };
}

/** Cambia las que vienen; las demás quedan como estaban. */
export async function setTrackUserPrefs(userId: string, input: Partial<TrackUserPrefs>, now = new Date()): Promise<TrackUserPrefs> {
  const next = { ...(await getTrackUserPrefs(userId)), ...input };
  const keys = Object.keys(COLUMNS) as Array<keyof TrackUserPrefs>;
  const cols = keys.map((k) => COLUMNS[k]);
  await getDb()
    .prepare(
      `INSERT INTO track_user_prefs (user_id, ${cols.join(', ')}, updated_at) VALUES (?, ${cols.map(() => '?').join(', ')}, ?)
       ON CONFLICT(user_id) DO UPDATE SET ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}, updated_at = excluded.updated_at`,
    )
    .run(userId, ...keys.map((k) => (next[k] ? 1 : 0)), now.toISOString());
  return next;
}

/** ¿Copiar la rama lo pasa a en curso? Solo desde backlog, por hacer o triage (nunca en curso, hecho ni cancelado). */
export function branchCopyShouldStart(category: string | null | undefined, triage: boolean): boolean {
  if (category === 'in_progress' || category === 'done' || category === 'cancelled') return false;
  return triage || category === 'backlog' || category === 'todo' || !category;
}

/**
 * La persona copió el nombre de la rama de git del issue (como Linear): según
 * sus preferencias, el issue pasa al primer estado en curso de su team y queda
 * asignado a ella si no tenía a nadie. Devuelve el issue cambiado, o null si
 * no hubo nada que cambiar. El acceso al issue lo valida la ruta; `ownerId`
 * es el workspace de la sesión.
 */
export async function applyBranchCopy(issueId: string, personId: string, ownerId: string): Promise<TrackIssueWithStatus | null> {
  const prefs = await getTrackUserPrefs(personId);
  if (!prefs.branchCopyStart && !prefs.branchCopyAssign) return null;
  const issue = await getIssue(issueId);
  if (!issue) return null;
  const patch: { assigneeId?: string; statusId?: string } = {};
  const canAssign = !issue.assignee_id && (prefs.branchCopyAssign || prefs.startAssignsMe) && (await isMember(issue.project_id, ownerId, personId));
  if (prefs.branchCopyAssign && canAssign) patch.assigneeId = personId;
  if (prefs.branchCopyStart && branchCopyShouldStart(issue.status_category, issue.triage === 1)) {
    const status = (await getDb()
      .prepare("SELECT id FROM track_statuses WHERE project_id = ? AND category = 'in_progress' ORDER BY position ASC LIMIT 1")
      .get(issue.project_id)) as { id: string } | undefined;
    if (status) patch.statusId = status.id;
  }
  // Pasar a en curso también puede asignar (startAssignsMe), como cualquier cambio de estado.
  if (patch.statusId && !patch.assigneeId && canAssign && prefs.startAssignsMe) patch.assigneeId = personId;
  if (!patch.assigneeId && !patch.statusId) return null;
  if (issue.triage === 1) {
    // Import diferido: track-bulk usa startAssigneeFor de acá.
    const { claimTriage } = await import('./track-bulk');
    await claimTriage(issue.id);
  }
  return (await updateIssue(issue.id, patch, personId)) ?? null;
}

/**
 * startAssignsMe: si la persona pasa a en curso un issue que no tiene a nadie
 * (y el cambio no elige asignado), devuelve su id para asignárselo. Si no, undefined.
 */
export async function startAssigneeFor(
  issue: Pick<TrackIssueWithStatus, 'assignee_id' | 'status_id' | 'project_id'>,
  payload: { statusId?: string | null; assigneeId?: string | null },
  personId: string,
  ownerId: string,
): Promise<string | undefined> {
  if (!payload.statusId || payload.statusId === issue.status_id || payload.assigneeId !== undefined || issue.assignee_id) return undefined;
  const status = await getStatus(payload.statusId);
  if (status?.category !== 'in_progress' || status.project_id !== issue.project_id) return undefined;
  if (!(await getTrackUserPrefs(personId)).startAssignsMe) return undefined;
  return (await isMember(issue.project_id, ownerId, personId)) ? personId : undefined;
}
