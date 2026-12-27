/**
 * Lines: cubrir una línea. Quien cubre a la dueña de una línea (vacaciones, licencia) la puede ver como ella la
 * tiene organizada: sus listas guardadas privadas y sus carpetas personales, solo de lectura.
 *
 * Privacidad (se resuelve acá, en el servidor; la pantalla no decide nada):
 * - Solo quien ve la línea hoy (numberAccessSql: visibilidad, acceso por persona, equipo o grupo de líneas; admins
 *   y dueño del workspace) recibe algo. Sin acceso, la respuesta es la misma que para una línea que no existe.
 *   Los invitados no reciben nada. Se mira en cada pedido: sacarle el acceso lo corta en el próximo.
 * - La línea tiene que estar a nombre de otra persona que sigue en el workspace. La propia no cuenta (ya es suya).
 * - Listas: solo las privadas de la dueña que no nombran otra línea (sin filtro de línea, o solo esta). Una lista
 *   armada para otra línea no sale nunca, tampoco su nombre. Al cubrir se aplican siempre sobre esta línea.
 * - Carpetas: solo las personales de la dueña que tienen algún chat de esta línea que quien mira puede ver, y de
 *   cada una solo esos chats. Una carpeta con chats de otras líneas no muestra ni su nombre.
 * - Nada más de la dueña sale de acá: ni sus notas, ni su Inbox, ni la línea que tiene elegida, ni el kanban.
 * - Qué chats se ven lo sigue decidiendo el acceso de quien mira (chatAccessSql), no el de la dueña.
 *
 * Dos formas de cubrir:
 * - "Ver como la organiza": lineOrganizations lee lo que la dueña tiene hoy, cada vez. Solo lee.
 * - "Mi copia": copyLineOrganization arma, a pedido (un clic, nunca por pedido de pantalla ni por cron), listas y
 *   carpetas PROPIAS de quien cubre con lo que la dueña tiene en ese momento. De ahí en más son filas de quien cubre
 *   (owner_id / person_id = quien cubre): las renombra, les cambia los filtros, mueve chats o las borra con las
 *   rutas de siempre, que solo tocan lo propio. Ninguna escritura de este archivo nombra una fila de la dueña.
 * Server-only.
 */
import { getDb } from './db';
import { chatAccessSql, numberAccessSql, type GroupsViewer } from './groups-access';
import { ME, parseLinesFilters, serializeLinesFilters, type LinesFilters } from './groups-filters';

export interface CoverPerson {
  id: string;
  name: string;
}

export interface CoverList {
  id: string;
  name: string;
  /** Los filtros de la lista tal como le sirven a quien cubre: sin líneas (la línea es la que se cubre) y con "míos" como los de la dueña. */
  filters: LinesFilters;
}

export interface CoverFolder {
  id: string;
  name: string;
  /** Chats de esta línea en la carpeta que quien mira puede ver. */
  chats: number;
}

export interface LineOrganization {
  numberId: string;
  owner: CoverPerson;
  lists: CoverList[];
  folders: CoverFolder[];
}

const MAX_LINES = 100;
const marks = (n: number) => Array.from({ length: n }, () => '?').join(',');

/**
 * Los filtros de una lista de la dueña para quien cubre `numberId`, o null si la lista no es de esta línea (nombra
 * alguna otra). Puro. "Asignados a mí" pasa a ser "asignados a la dueña": es lo que ella ve al abrir su lista.
 */
export function coverFilters(raw: unknown, numberId: string, ownerId: string): LinesFilters | null {
  const f = parseLinesFilters(raw);
  if (f.lines?.some((id) => id !== numberId)) return null;
  const { lines: _lines, ...rest } = f;
  if (rest.assignees?.length) rest.assignees = rest.assignees.map((a) => (a === ME ? ownerId : a));
  return parseLinesFilters(rest);
}

interface CoveredLine {
  id: string;
  owner_id: string;
}

/** Las líneas que `viewer` ve y están a nombre de otra persona del workspace (todas, o solo `numberId`). */
async function coveredLines(viewer: GroupsViewer, numberId?: string): Promise<Array<CoveredLine & { owner: CoverPerson }>> {
  if (viewer.role === 'guest') return [];
  const access = numberAccessSql(viewer);
  const rows = (await getDb()
    .prepare(
      `SELECT n.id, n.owner_id FROM groups_numbers n
        WHERE n.user_id = ? AND n.owner_id IS NOT NULL AND n.owner_id != '' AND n.owner_id != ?${numberId ? ' AND n.id = ?' : ''}${access ? ` AND ${access.sql}` : ''}
        ORDER BY n.id LIMIT ${MAX_LINES}`,
    )
    .all(viewer.ws, viewer.me, ...(numberId ? [numberId] : []), ...(access?.args ?? []))) as unknown as CoveredLine[];
  if (!rows.length) return [];
  // La dueña tiene que seguir en el workspace (dueño o miembro, sin invitados): de alguien que se fue no se muestra nada.
  const { listPeople } = await import('./groups');
  const people = new Map((await listPeople(viewer.ws)).map((p) => [p.id, p.name || p.email]));
  return rows.filter((r) => people.has(r.owner_id)).map((r) => ({ ...r, owner: { id: r.owner_id, name: people.get(r.owner_id) ?? '' } }));
}

/**
 * Cómo tiene organizada cada dueña las líneas que `viewer` puede cubrir (o solo `numberId`). Una línea que no ve, que
 * no existe, que es suya o que no tiene dueña no aparece. Dos o tres lecturas en total, sin importar cuántas líneas.
 */
export async function lineOrganizations(viewer: GroupsViewer, numberId?: string): Promise<LineOrganization[]> {
  const lines = await coveredLines(viewer, numberId);
  if (!lines.length) return [];
  const db = getDb();
  const owners = [...new Set(lines.map((l) => l.owner_id))];
  const listRows = (await db
    .prepare(
      `SELECT id, owner_id, name, filters FROM groups_saved_lists
        WHERE user_id = ? AND shared = 0 AND owner_id IN (${marks(owners.length)}) ORDER BY position, name COLLATE NOCASE, id`,
    )
    .all(viewer.ws, ...owners)) as Array<{ id: string; owner_id: string; name: string; filters: string }>;
  const chats = chatAccessSql(viewer, 'c');
  // La carpeta es de la dueña de la línea del chat (cf.person_id = n.owner_id y f.owner_id = n.owner_id): la de otra
  // persona, o una del equipo, no entra aunque el chat esté ahí.
  const folderRows = (await db
    .prepare(
      `SELECT c.number_id, f.id, f.name, COUNT(*) AS chats
         FROM groups_chats c
         JOIN groups_numbers n ON n.id = c.number_id AND n.user_id = c.user_id
         JOIN groups_chat_folders cf ON cf.chat_id = c.id AND cf.user_id = c.user_id AND cf.person_id = n.owner_id
         JOIN groups_folders f ON f.id = cf.folder_id AND f.user_id = c.user_id AND f.owner_id = n.owner_id AND f.scope != 'team'
        WHERE c.user_id = ? AND c.number_id IN (${marks(lines.length)}) AND c.hidden_at IS NULL AND c.archived_at IS NULL${chats ? ` AND ${chats.sql}` : ''}
        GROUP BY c.number_id, f.id ORDER BY f.position, f.name COLLATE NOCASE, f.id`,
    )
    .all(viewer.ws, ...lines.map((l) => l.id), ...(chats?.args ?? []))) as Array<{ number_id: string; id: string; name: string; chats: number }>;

  return lines.map((line) => {
    const lists: CoverList[] = [];
    for (const r of listRows) {
      if (r.owner_id !== line.owner_id) continue;
      let raw: unknown = {};
      try {
        raw = JSON.parse(r.filters);
      } catch {
        raw = {};
      }
      const filters = coverFilters(raw, line.id, line.owner_id);
      if (filters) lists.push({ id: r.id, name: r.name, filters });
    }
    const folders = folderRows.filter((r) => r.number_id === line.id).map((r) => ({ id: r.id, name: r.name, chats: Number(r.chats) }));
    return { numberId: line.id, owner: line.owner, lists, folders };
  });
}

/** La organización de la dueña de una línea, o null si `viewer` no la puede cubrir (no la ve, no existe, es suya o no tiene dueña). */
export async function lineOrganization(viewer: GroupsViewer, numberId: string): Promise<LineOrganization | null> {
  if (!numberId) return null;
  return (await lineOrganizations(viewer, numberId))[0] ?? null;
}

/**
 * Una carpeta personal de la dueña de `numberId`, para listar sus chats de esa línea (ChatQuery.ownerFolder). null si
 * `viewer` no puede cubrir la línea o la carpeta no es una personal de su dueña: para quien pide, no existe.
 */
export async function ownerFolderScope(viewer: GroupsViewer, numberId: string, folderId: string): Promise<{ numberId: string; ownerId: string; folderId: string } | null> {
  if (!numberId || !folderId) return null;
  const [line] = await coveredLines(viewer, numberId);
  if (!line) return null;
  const row = await getDb()
    .prepare("SELECT 1 AS x FROM groups_folders WHERE id = ? AND user_id = ? AND owner_id = ? AND scope != 'team'")
    .get(folderId, viewer.ws, line.owner_id);
  return row ? { numberId: line.id, ownerId: line.owner_id, folderId } : null;
}

export interface CoverCopyResult {
  owner: CoverPerson;
  /** Listas nuevas de quien cubre (las que ya tenía iguales no se repiten). */
  lists: number;
  /** Carpetas de quien cubre que quedaron con chats de la copia (nuevas o ya suyas con ese nombre). */
  folders: number;
  /** Chats que quedaron guardados en esas carpetas. Los que quien cubre ya tenía en una carpeta suya no se mueven. */
  chats: number;
}

/**
 * "Mi copia": pasa la organización de la dueña de `numberId` a listas y carpetas propias de `viewer`, para tocarlas
 * sin cambiar nada de ella. null si no puede cubrir la línea (misma regla que para verla).
 * - Cada lista privada de la dueña para esta línea queda como lista privada de quien cubre, con los mismos filtros
 *   y fija en esta línea. Repetir la copia no duplica: una propia con el mismo nombre y los mismos filtros se deja.
 * - Cada carpeta de la dueña con chats de esta línea queda como carpeta personal de quien cubre con el mismo nombre
 *   (si ya tiene una con ese nombre en el primer nivel, se usa esa), con los chats de esta línea que quien cubre
 *   puede ver. Un chat que ya tenía en una carpeta suya se queda donde estaba.
 * Escribe solo filas de `viewer.me` (createSavedList, createFolder y moveChatsToFolder, las mismas de la bandeja).
 */
export async function copyLineOrganization(viewer: GroupsViewer, numberId: string): Promise<CoverCopyResult | null> {
  const org = await lineOrganization(viewer, numberId);
  if (!org) return null;
  const db = getDb();
  const { createSavedList, listSavedLists } = await import('./groups-org');
  const { createFolder, moveChatsToFolder } = await import('./groups-lines');
  const out: CoverCopyResult = { owner: org.owner, lists: 0, folders: 0, chats: 0 };

  const mine = (await listSavedLists(viewer.ws, viewer.me)).filter((l) => l.ownerId === viewer.me);
  const have = new Set(mine.map((l) => `${l.name}\u0000${serializeLinesFilters(l.filters)}`));
  for (const l of org.lists) {
    const filters = parseLinesFilters({ ...l.filters, lines: [numberId] });
    const key = `${l.name}\u0000${serializeLinesFilters(filters)}`;
    if (have.has(key)) continue;
    await createSavedList(viewer.ws, viewer.me, { name: l.name, shared: false, filters });
    have.add(key);
    out.lists += 1;
  }

  if (org.folders.length) {
    const chats = chatAccessSql(viewer, 'c');
    for (const f of org.folders) {
      // Los chats de esta línea que la dueña tiene en la carpeta, que quien cubre ve y todavía no guardó en una suya.
      const rows = (await db
        .prepare(
          `SELECT c.id FROM groups_chats c
             JOIN groups_chat_folders cf ON cf.chat_id = c.id AND cf.user_id = c.user_id AND cf.person_id = ? AND cf.folder_id = ?
            WHERE c.user_id = ? AND c.number_id = ? AND c.hidden_at IS NULL AND c.archived_at IS NULL${chats ? ` AND ${chats.sql}` : ''}
              AND NOT EXISTS (SELECT 1 FROM groups_chat_folders zmine WHERE zmine.chat_id = c.id AND zmine.person_id = ?)
            ORDER BY c.id LIMIT 200`,
        )
        .all(org.owner.id, f.id, viewer.ws, numberId, ...(chats?.args ?? []), viewer.me)) as Array<{ id: string }>;
      if (!rows.length) continue;
      const existing = (await db
        .prepare("SELECT id FROM groups_folders WHERE user_id = ? AND owner_id = ? AND scope = 'personal' AND parent_id IS NULL AND name = ? COLLATE NOCASE ORDER BY position, id LIMIT 1")
        .get(viewer.ws, viewer.me, f.name)) as { id: string } | undefined;
      const folderId = existing?.id ?? (await createFolder(viewer.ws, viewer.me, { name: f.name })).id;
      const moved = await moveChatsToFolder(viewer.ws, viewer, rows.map((r) => r.id), folderId);
      out.folders += 1;
      out.chats += moved.updated;
    }
  }
  return out;
}
