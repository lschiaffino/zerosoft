/**
 * CRM — carpetas del catálogo de productos (como las de la biblioteca de
 * productos de HubSpot). Server-only.
 *
 * Una carpeta es del workspace, de un solo nivel, como en HubSpot. Cada
 * producto está en una carpeta o en ninguna (crm_products.folder_id). Los
 * nombres son únicos en el workspace (sin distinguir mayúsculas), así la
 * carpeta de un producto nunca es ambigua en la tabla ni en el selector de
 * line items.
 *
 * El catálogo lo editan el dueño y los admins (lo chequea la ruta); todos lo
 * consultan. Borrar una carpeta no borra productos: quedan sin carpeta.
 */
import { dbBatch, getDb, type Db } from './db';

export const MAX_PRODUCT_FOLDERS = 200;
export const PRODUCT_FOLDER_NAME_MAX = 80;

export interface ProductFolder {
  id: string;
  name: string;
  created_at: string;
}

export type ProductFolderError = 'missing_name' | 'folder_exists' | 'too_many_folders' | 'not_found';
export type ProductFolderResult = { ok: true; row: ProductFolder } | { ok: false; error: ProductFolderError };

const COLS = 'id, name, created_at';

/** Nombre limpio: sin espacios de más y con el tope de largo. Puro. */
export function cleanProductFolderName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, PRODUCT_FOLDER_NAME_MAX);
}

/** Carpetas del workspace por nombre (sin distinguir mayúsculas). */
export async function listProductFolders(workspaceId: string, db: Db = getDb()): Promise<ProductFolder[]> {
  return (await db
    .prepare(`SELECT ${COLS} FROM crm_product_folders WHERE user_id = ? ORDER BY name COLLATE NOCASE ASC, created_at ASC`)
    .all(workspaceId)) as ProductFolder[];
}

async function getProductFolder(workspaceId: string, id: string, db: Db): Promise<ProductFolder | null> {
  return (
    ((await db.prepare(`SELECT ${COLS} FROM crm_product_folders WHERE id = ? AND user_id = ?`).get(id, workspaceId)) as
      | ProductFolder
      | undefined) ?? null
  );
}

/** ¿La carpeta es de este workspace? */
export async function productFolderExists(workspaceId: string, id: string, db: Db = getDb()): Promise<boolean> {
  return !!(await db.prepare('SELECT 1 FROM crm_product_folders WHERE id = ? AND user_id = ?').get(id, workspaceId));
}

async function nameTaken(workspaceId: string, name: string, exceptId: string | null, db: Db): Promise<boolean> {
  return !!(await db
    .prepare('SELECT 1 FROM crm_product_folders WHERE user_id = ? AND lower(name) = lower(?) AND id != ?')
    .get(workspaceId, name, exceptId ?? ''));
}

export async function createProductFolder(workspaceId: string, rawName: string, db: Db = getDb()): Promise<ProductFolderResult> {
  const name = cleanProductFolderName(rawName);
  if (!name) return { ok: false, error: 'missing_name' };
  const count = ((await db.prepare('SELECT COUNT(*) AS c FROM crm_product_folders WHERE user_id = ?').get(workspaceId)) as { c: number }).c;
  if (count >= MAX_PRODUCT_FOLDERS) return { ok: false, error: 'too_many_folders' };
  if (await nameTaken(workspaceId, name, null, db)) return { ok: false, error: 'folder_exists' };
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO crm_product_folders (id, user_id, name) VALUES (?, ?, ?)').run(id, workspaceId, name);
  return { ok: true, row: (await getProductFolder(workspaceId, id, db))! };
}

export async function renameProductFolder(workspaceId: string, id: string, rawName: string, db: Db = getDb()): Promise<ProductFolderResult> {
  if (!(await getProductFolder(workspaceId, id, db))) return { ok: false, error: 'not_found' };
  const name = cleanProductFolderName(rawName);
  if (!name) return { ok: false, error: 'missing_name' };
  if (await nameTaken(workspaceId, name, id, db)) return { ok: false, error: 'folder_exists' };
  await db.prepare('UPDATE crm_product_folders SET name = ? WHERE id = ? AND user_id = ?').run(name, id, workspaceId);
  return { ok: true, row: (await getProductFolder(workspaceId, id, db))! };
}

/** Borra la carpeta; sus productos (también los archivados) quedan sin carpeta. false si no existe. */
export async function deleteProductFolder(workspaceId: string, id: string, db: Db = getDb()): Promise<boolean> {
  if (!(await getProductFolder(workspaceId, id, db))) return false;
  await dbBatch([
    { sql: 'UPDATE crm_products SET folder_id = NULL WHERE user_id = ? AND folder_id = ?', args: [workspaceId, id] },
    { sql: 'DELETE FROM crm_product_folders WHERE id = ? AND user_id = ?', args: [id, workspaceId] },
  ]);
  return true;
}

/**
 * Productos por carpeta (clave null = sin carpeta), con el mismo filtro de
 * activos que la tabla. Un folder_id que ya no existe cuenta como sin carpeta.
 */
export async function productFolderCounts(
  workspaceId: string,
  opts: { active?: boolean } = {},
  db: Db = getDb(),
): Promise<Map<string | null, number>> {
  const where = ['p.user_id = ?'];
  const args: Array<string | number> = [workspaceId];
  if (opts.active !== undefined) {
    where.push('p.active = ?');
    args.push(opts.active ? 1 : 0);
  }
  const rows = (await db
    .prepare(
      `SELECT f.id AS folder_id, COUNT(*) AS c FROM crm_products p
       LEFT JOIN crm_product_folders f ON f.id = p.folder_id AND f.user_id = p.user_id
       WHERE ${where.join(' AND ')} GROUP BY f.id`,
    )
    .all(...args)) as Array<{ folder_id: string | null; c: number }>;
  return new Map(rows.map((r) => [r.folder_id, r.c]));
}

