/**
 * Projects, initiatives, cycles, labels y documentos favoritos (la estrella,
 * como Linear): por persona, se ven en el sidebar de Track junto a los issues y
 * vistas favoritos. Al listar solo salen los que la persona puede ver ahora
 * (otro workspace, team privado, invitados, una página de Docs sin acceso) y
 * que no están archivados ni borrados.
 */
import { getDb } from './db';
import { getAccessiblePlan, type WorkspaceScope } from './track-plans';
import { getAccessibleInitiative } from './track-initiatives';
import { canAccessTrackProject, getCycle, getProject } from './track-data';
import { getLabel, safeLabelColor, trackWorkspaceId, type TrackLabel } from './track-labels';
import { getDocAccess, getDocPageRow, type DocsActor } from './docs';

/**
 * El label si la persona lo ve: del workspace de la sesión y, si es de un team,
 * de un team al que tiene acceso (privados incluidos).
 */
export async function getAccessibleLabel(id: string, scope: WorkspaceScope): Promise<TrackLabel | null> {
  const label = await getLabel(trackWorkspaceId(scope.teamId, scope.ownerId), id);
  if (!label) return null;
  if (label.project_id) {
    const team = await getProject(label.project_id);
    if (!team || !(await canAccessTrackProject(team, scope.teamId, scope.ownerId))) return null;
  }
  return label;
}

/** 'doc' es un documento de Track: una página de Docs (lib/track-documents.ts). */
export const FAVORITE_KINDS = ['plan', 'initiative', 'cycle', 'label', 'doc'] as const;
export type FavoriteKind = (typeof FAVORITE_KINDS)[number];

export interface EntityFavorite {
  kind: FavoriteKind;
  id: string;
  name: string;
  icon: string | null;
  /** Nombre del team (solo cycles: "Cycle 12" solo no dice de qué team es). */
  team_name?: string;
  /** Color del label (solo labels: el sidebar muestra su punto). */
  color?: string;
}

type Found = { id: string; name: string; icon: string | null; archived: boolean; team_name?: string; color?: string };

/**
 * El documento si la persona lo abre en Docs: del workspace de la sesión, con
 * acceso de miembro o compartido con ella (publicado o con link público no
 * alcanza: no es "su" documento).
 */
async function accessibleDoc(id: string, actor: DocsActor | undefined): Promise<Found | null> {
  if (!actor) return null;
  const page = await getDocPageRow(id);
  if (!page || page.user_id !== actor.id) return null;
  if (!(await getDocAccess(page, actor, { includePublished: false, includePublicLink: false }))) return null;
  // El ícono de una página puede ser una imagen subida: el sidebar usa el de documento.
  return { id: page.id, name: page.title, icon: null, archived: page.archived === 1 };
}

/** El project, initiative, cycle, label o documento si la persona lo ve (null si no existe, es de otro workspace o no tiene acceso). */
async function accessible(kind: FavoriteKind, id: string, scope: WorkspaceScope, actor?: DocsActor): Promise<Found | null> {
  if (kind === 'doc') return accessibleDoc(id, actor);
  if (kind === 'plan') {
    const p = await getAccessiblePlan(id, scope);
    return p ? { id: p.id, name: p.name, icon: p.icon, archived: Boolean(p.archived_at) } : null;
  }
  if (kind === 'initiative') {
    const i = await getAccessibleInitiative(id, scope);
    return i ? { id: i.id, name: i.name, icon: i.icon, archived: false } : null;
  }
  if (kind === 'label') {
    const l = await getAccessibleLabel(id, scope);
    return l ? { id: l.id, name: l.name, icon: null, archived: false, color: safeLabelColor(l.color) } : null;
  }
  const c = await getCycle(id);
  if (!c) return null;
  const team = await getProject(c.project_id);
  if (!team || !(await canAccessTrackProject(team, scope.teamId, scope.ownerId))) return null;
  // Un team archivado no sale en el sidebar: sus cycles tampoco.
  return { id: c.id, name: c.name, icon: null, archived: team.status !== 'active', team_name: team.name };
}

export async function isEntityFavorite(kind: FavoriteKind, id: string, userId: string): Promise<boolean> {
  const row = await getDb()
    .prepare('SELECT 1 AS x FROM track_entity_favorites WHERE user_id = ? AND kind = ? AND entity_id = ?')
    .get(userId, kind, id);
  return Boolean(row);
}

/**
 * Marca o saca de favoritos. Devuelve el estado final, o null si la persona
 * no ve el project, la initiative o el cycle (la ruta responde 404).
 */
export async function setEntityFavorite(
  kind: FavoriteKind,
  id: string,
  scope: WorkspaceScope,
  userId: string,
  on: boolean,
  actor?: DocsActor,
): Promise<boolean | null> {
  const found = await accessible(kind, id, scope, actor);
  if (!found) return null;
  const db = getDb();
  if (on) {
    await db
      .prepare('INSERT OR IGNORE INTO track_entity_favorites (user_id, kind, entity_id, created_at) VALUES (?, ?, ?, ?)')
      .run(userId, kind, found.id, new Date().toISOString());
  } else {
    await db.prepare('DELETE FROM track_entity_favorites WHERE user_id = ? AND kind = ? AND entity_id = ?').run(userId, kind, found.id);
  }
  return isEntityFavorite(kind, found.id, userId);
}

/** Favoritos de la persona en el orden en que los marcó (máximo 50). */
export async function listEntityFavorites(scope: WorkspaceScope, userId: string, actor?: DocsActor): Promise<EntityFavorite[]> {
  const rows = (await getDb()
    .prepare('SELECT kind, entity_id FROM track_entity_favorites WHERE user_id = ? ORDER BY created_at ASC, entity_id ASC LIMIT 50')
    .all(userId)) as Array<{ kind: string; entity_id: string }>;
  const out: EntityFavorite[] = [];
  for (const r of rows) {
    if (!(FAVORITE_KINDS as readonly string[]).includes(r.kind)) continue;
    const kind = r.kind as FavoriteKind;
    const found = await accessible(kind, r.entity_id, scope, actor);
    if (!found || found.archived) continue;
    out.push({
      kind,
      id: found.id,
      name: found.name,
      icon: found.icon,
      ...(found.team_name ? { team_name: found.team_name } : {}),
      ...(found.color ? { color: found.color } : {}),
    });
  }
  return out;
}
