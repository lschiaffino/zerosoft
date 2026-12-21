/** Notes: preferencias por persona (inicio con widgets, bloc rápido, libreta por defecto). Server-only. */
import { getDb } from './db';
import type { NoteOwner } from './notes';
import { cleanHomeWidgets, DEFAULT_HOME_WIDGETS, type HomeWidget } from './notes-home';

export interface NotePrefs {
  home: HomeWidget[];
  scratch: string;
  /**
   * Libreta donde caen las notas nuevas sin libreta abierta, los recortes y
   * las notas por email sin @libreta. null = sin libreta. Si la libreta ya no
   * existe (o no es de esta persona) vale null.
   */
  defaultNotebookId: string | null;
}

/** El JOIN descarta una libreta borrada o que ya no es de la persona. */
const PREFS_SELECT = `SELECT p.home, p.scratch, nb.id AS default_notebook_id
  FROM note_prefs p
  LEFT JOIN note_notebooks nb ON nb.id = p.default_notebook_id AND nb.workspace_id = p.workspace_id AND nb.person_id = p.person_id
  WHERE p.workspace_id = ? AND p.person_id = ?`;

export async function getNotePrefs(owner: NoteOwner): Promise<NotePrefs> {
  const row = (await getDb().prepare(PREFS_SELECT).get(owner.workspaceId, owner.personId)) as
    | { home: string | null; scratch: string; default_notebook_id: string | null }
    | undefined;
  let home: HomeWidget[] = [...DEFAULT_HOME_WIDGETS];
  if (row?.home) {
    try {
      home = cleanHomeWidgets(JSON.parse(row.home));
    } catch {
      // Valor roto: el inicio de fábrica.
    }
  }
  return { home, scratch: row?.scratch ?? '', defaultNotebookId: row?.default_notebook_id ?? null };
}

/** Libreta por defecto de la persona (null si no eligió o ya no existe). */
export async function getDefaultNotebookId(owner: NoteOwner): Promise<string | null> {
  return (await getNotePrefs(owner)).defaultNotebookId;
}

/** La libreta no es de la persona (o no existe): no se guarda como libreta por defecto. */
export class DefaultNotebookError extends Error {
  constructor() {
    super('notebook_not_found');
  }
}

export async function ensureNotePrefsRow(owner: NoteOwner): Promise<void> {
  await getDb().prepare('INSERT OR IGNORE INTO note_prefs (workspace_id, person_id) VALUES (?, ?)').run(owner.workspaceId, owner.personId);
}

export async function saveNotePrefs(
  owner: NoteOwner,
  patch: { home?: string[]; scratch?: string; defaultNotebookId?: string | null },
): Promise<NotePrefs> {
  const db = getDb();
  if (patch.defaultNotebookId) {
    const nb = await db
      .prepare('SELECT id FROM note_notebooks WHERE id = ? AND workspace_id = ? AND person_id = ?')
      .get(patch.defaultNotebookId, owner.workspaceId, owner.personId);
    if (!nb) throw new DefaultNotebookError();
  }
  await ensureNotePrefsRow(owner);
  if (patch.home !== undefined) {
    await db.prepare('UPDATE note_prefs SET home = ? WHERE workspace_id = ? AND person_id = ?').run(JSON.stringify(cleanHomeWidgets(patch.home)), owner.workspaceId, owner.personId);
  }
  if (patch.scratch !== undefined) {
    await db.prepare('UPDATE note_prefs SET scratch = ? WHERE workspace_id = ? AND person_id = ?').run(patch.scratch, owner.workspaceId, owner.personId);
  }
  if (patch.defaultNotebookId !== undefined) {
    await db
      .prepare('UPDATE note_prefs SET default_notebook_id = ? WHERE workspace_id = ? AND person_id = ?')
      .run(patch.defaultNotebookId, owner.workspaceId, owner.personId);
  }
  return getNotePrefs(owner);
}
