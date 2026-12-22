/**
 * Projects e initiatives favoritos (la estrella del header, como Linear): por
 * persona, se ven en el sidebar de Track junto a los issues y vistas
 * favoritos. Al listar solo salen los que la persona puede ver ahora (otro
 * workspace, invitados) y que no están archivados ni borrados.
 */
import { getDb } from './db';
import { getAccessiblePlan, type WorkspaceScope } from './track-plans';
import { getAccessibleInitiative } from './track-initiatives';

export const FAVORITE_KINDS = ['plan', 'initiative'] as const;
export type FavoriteKind = (typeof FAVORITE_KINDS)[number];

export interface EntityFavorite {
  kind: FavoriteKind;
  id: string;
  name: string;
  icon: string | null;
}

/** El project o initiative si la persona lo ve (null si no existe, es de otro workspace o es invitado). */
async function accessible(
  kind: FavoriteKind,
  id: string,
  scope: WorkspaceScope,
): Promise<{
  id: string;
  name: string;
  icon: string | null;
  archived: boolean;
} | null> {
  if (kind === 'plan') {
    const p = await getAccessiblePlan(id, scope);
    return p
      ? {
          id: p.id,
          name: p.name,
          icon: p.icon,
          archived: Boolean(p.archived_at),
        }
      : null;
  }
  const i = await getAccessibleInitiative(id, scope);
  return i ? { id: i.id, name: i.name, icon: i.icon, archived: false } : null;
}

export async function isEntityFavorite(kind: FavoriteKind, id: string, userId: string): Promise<boolean> {
  const row = await getDb()
    .prepare('SELECT 1 AS x FROM track_entity_favorites WHERE user_id = ? AND kind = ? AND entity_id = ?')
    .get(userId, kind, id);
  return Boolean(row);
}

/**
 * Marca o saca de favoritos. Devuelve el estado final, o null si la persona
 * no ve el project o la initiative (la ruta responde 404).
 */
export async function setEntityFavorite(
  kind: FavoriteKind,
  id: string,
  scope: WorkspaceScope,
  userId: string,
  on: boolean,
): Promise<boolean | null> {
  const found = await accessible(kind, id, scope);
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
export async function listEntityFavorites(scope: WorkspaceScope, userId: string): Promise<EntityFavorite[]> {
  const rows = (await getDb()
    .prepare('SELECT kind, entity_id FROM track_entity_favorites WHERE user_id = ? ORDER BY created_at ASC, entity_id ASC LIMIT 50')
    .all(userId)) as Array<{ kind: string; entity_id: string }>;
  const out: EntityFavorite[] = [];
  for (const r of rows) {
    if (!(FAVORITE_KINDS as readonly string[]).includes(r.kind)) continue;
    const kind = r.kind as FavoriteKind;
    const found = await accessible(kind, r.entity_id, scope);
    if (!found || found.archived) continue;
    out.push({ kind, id: found.id, name: found.name, icon: found.icon });
  }
  return out;
}
