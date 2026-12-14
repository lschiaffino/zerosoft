/**
 * Track: documentos de projects e iniciativas, como en Linear. Un documento
 * es una página de Docs enlazada al project o a la iniciativa
 * (track_documents): se lista en su página, se crea desde ahí o se suma una
 * que ya existe, y se quita de la lista sin borrar la página.
 *
 * Acceso: el project o la iniciativa los valida la ruta (planningContext +
 * getAccessiblePlan/Initiative). Cada página se muestra solo a quien puede
 * abrirla en Docs (teamspaces cerrados, privados, compartidas): las demás no
 * aparecen, ni su título.
 */
import { getDb, type DocsPageRow } from './db';
import { createDocPage, getDocAccess, getDocPageRow } from './docs';
import { canCreateDocPage } from './docs-guard';
import type { SessionUser } from './session';

/** 'team' es un team de Track (track_projects en el código): documentos del team, como en Linear. */
export type DocumentEntityType = 'plan' | 'initiative' | 'team';

export interface TrackDocument {
  id: string;
  title: string;
  icon: string | null;
  updated_at: string;
  added_at: string;
}

export function docHref(pageId: string): string {
  return `/app/docs/${pageId}`;
}

/** Documentos del project o la iniciativa que esta persona puede abrir, en el orden en que se sumaron. */
export async function listEntityDocuments(type: DocumentEntityType, entityId: string, user: SessionUser): Promise<TrackDocument[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT d.*, td.created_at AS added_at FROM track_documents td
       JOIN docs_pages d ON d.id = td.page_id
       WHERE td.entity_type = ? AND td.entity_id = ? AND d.archived = 0
       ORDER BY td.created_at ASC, d.title ASC
       LIMIT 200`,
    )
    .all(type, entityId)) as Array<DocsPageRow & { added_at: string }>;
  const out: TrackDocument[] = [];
  for (const r of rows) {
    if (!(await getDocAccess(r, user))) continue;
    out.push({ id: r.id, title: r.title, icon: r.icon, updated_at: r.updated_at, added_at: r.added_at });
  }
  return out;
}

async function link(type: DocumentEntityType, entityId: string, page: Pick<DocsPageRow, 'id' | 'user_id'>, actorId: string | null): Promise<void> {
  await getDb()
    .prepare(
      `INSERT OR IGNORE INTO track_documents (entity_type, entity_id, page_id, workspace_id, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(type, entityId, page.id, page.user_id, actorId, new Date().toISOString());
}

export type DocumentResult = { ok: true; document: TrackDocument } | { ok: false; error: 'not_found' | 'forbidden' };

/** Suma una página de Docs que ya existe (del workspace y que quien la suma puede abrir). */
export async function addEntityDocument(type: DocumentEntityType, entityId: string, pageId: string, user: SessionUser, actorId: string): Promise<DocumentResult> {
  const page = await getDocPageRow(pageId);
  if (!page || page.user_id !== user.id || page.archived === 1 || !(await getDocAccess(page, user))) return { ok: false, error: 'not_found' };
  await link(type, entityId, page, actorId);
  return { ok: true, document: toDocument(page) };
}

/**
 * Crea una página de Docs del workspace (primer nivel, como "Nuevo documento"
 * de Linear) y la suma. Quien no puede crear páginas en Docs: forbidden.
 */
export async function createEntityDocument(
  type: DocumentEntityType,
  entityId: string,
  title: string,
  user: SessionUser,
  actorId: string,
): Promise<DocumentResult & { page?: DocsPageRow }> {
  if (!(await canCreateDocPage(user, {}))) return { ok: false, error: 'forbidden' };
  const created = await createDocPage(user.id, { title: title.trim() });
  const page = await getDocPageRow(created.id);
  if (!page) return { ok: false, error: 'not_found' };
  await link(type, entityId, page, actorId);
  return { ok: true, document: toDocument(page), page };
}

/** Quita el documento de la lista (la página sigue en Docs). */
export async function removeEntityDocument(type: DocumentEntityType, entityId: string, pageId: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM track_documents WHERE entity_type = ? AND entity_id = ? AND page_id = ?').run(type, entityId, pageId);
  return res.changes > 0;
}

/** Flow (paso "Track: documento"): enlaza la página que el flow acaba de crear en Docs. */
export async function linkEntityDocument(type: DocumentEntityType, entityId: string, pageId: string, workspaceId: string, actorId: string): Promise<void> {
  await link(type, entityId, { id: pageId, user_id: workspaceId }, actorId);
}

/** Importadores: enlaza sin pasar por permisos (la página es del workspace que importa). */
export async function linkImportedDocument(type: DocumentEntityType, entityId: string, pageId: string, workspaceId: string): Promise<void> {
  await link(type, entityId, { id: pageId, user_id: workspaceId }, null);
}

function toDocument(page: DocsPageRow): TrackDocument {
  return { id: page.id, title: page.title, icon: page.icon, updated_at: page.updated_at, added_at: new Date().toISOString() };
}
