/**
 * Listas de contactos en la API v1 (como /crm/v3/lists de HubSpot). Mismas
 * reglas que la app: una lista dinámica que filtra por un campo que la key
 * tiene oculto no existe para ella, y los miembros son solo los contactos que
 * la key ve (lib/crm-list-access.ts).
 */
import { parseListFilter, type ListWithCount } from './crm';
import { getDb } from './db';
import type { CrmListRow } from './schema/types';

export function apiList(list: CrmListRow | ListWithCount) {
  return {
    id: list.id,
    name: list.name,
    kind: list.kind,
    entity: list.entity,
    folderId: list.folder_id,
    filter: list.kind === 'dynamic' ? parseListFilter(list.filter) : null,
    createdAt: list.created_at,
    ...('memberCount' in list ? { memberCount: list.memberCount } : {}),
  };
}

/** static, dynamic o null si la lista no es del workspace. */
export async function listKind(workspaceId: string, id: string): Promise<'static' | 'dynamic' | null> {
  const row = (await getDb().prepare('SELECT kind FROM crm_lists WHERE id = ? AND user_id = ?').get(id, workspaceId)) as
    | { kind: 'static' | 'dynamic' }
    | undefined;
  return row?.kind ?? null;
}
