/**
 * Catálogo de productos para mandar en un chat de WhatsApp, como el de WhatsApp Business: nombre, precio, descripción,
 * link y una foto. En Lines es uno por workspace (lo arma cualquiera del equipo desde Ajustes › Respuestas rápidas) y
 * en Inbox es de cada persona (Ajustes › Catálogo). En el chat, Adjuntar › Catálogo elige un producto: la foto va a la
 * bandeja de adjuntos con el nombre, el precio, la descripción y el link como pie (o, sin foto, ese texto al campo).
 * La foto se guarda como el archivo de una respuesta rápida (lib/saved-reply-media.ts). Server-only.
 */
import { randomUUID } from 'crypto';
import { getDb } from './db';
import { mediaOf, storeSavedMedia, type SavedMedia } from './saved-reply-media';
import { deleteOwnedUploads } from './uploads';

export type CatalogApp = 'groups' | 'inbox';

/** De quién es el catálogo: en Lines, el workspace (`owner` = `ws`); en Inbox, la persona. */
export interface CatalogScope {
  app: CatalogApp;
  owner: string;
  ws: string;
}

export interface CatalogProduct {
  id: string;
  name: string;
  price: string;
  description: string;
  link: string;
  /** La foto. Se baja por GET /api/<app>/catalog?media=<id>. */
  media?: SavedMedia;
}

export interface CatalogInput {
  name?: string;
  price?: string;
  description?: string;
  link?: string;
}

export const CATALOG_MAX = 500;
export const CATALOG_LIMITS = { name: 120, price: 40, description: 1000, link: 500 } as const;

export class CatalogError extends Error {
  constructor(
    public code: 'invalid_input' | 'invalid_url' | 'not_found' | 'too_many' | 'not_image' | 'conflict',
    public status: number,
  ) {
    super(code);
  }
}

type Row = {
  id: string;
  name: string;
  price: string;
  description: string;
  link: string;
  media_url: string;
  media_name: string;
  media_type: string;
  media_size: number;
};

const COLS = 'id, name, price, description, link, media_url, media_name, media_type, media_size';

function dto(r: Row): CatalogProduct {
  const media = mediaOf(r);
  return { id: r.id, name: r.name, price: r.price, description: r.description, link: r.link, ...(media ? { media } : {}) };
}

function nowIso(): string {
  return new Date().toISOString();
}

/** Un link http(s) (sin esquema se le pone https://); vacío si no vino. */
export function cleanLink(raw: string | undefined): string {
  const v = String(raw ?? '').trim().slice(0, CATALOG_LIMITS.link);
  if (!v) return '';
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new CatalogError('invalid_url', 400);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new CatalogError('invalid_url', 400);
  if (!url.hostname.includes('.')) throw new CatalogError('invalid_url', 400);
  return url.toString();
}

export function cleanCatalogInput(input: CatalogInput): Required<CatalogInput> {
  const one = (v: string | undefined, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const name = one(input.name, CATALOG_LIMITS.name);
  if (!name) throw new CatalogError('invalid_input', 400);
  return {
    name,
    price: one(input.price, CATALOG_LIMITS.price),
    // Desde Ajustes llega en un multipart, que trae los saltos de línea como \r\n: se guardan como \n.
    description: String(input.description ?? '').replace(/\r\n?/g, '\n').trim().slice(0, CATALOG_LIMITS.description),
    link: cleanLink(input.link),
  };
}


async function row(s: CatalogScope, id: string): Promise<Row | null> {
  return ((await getDb().prepare(`SELECT ${COLS} FROM wa_catalog_products WHERE id = ? AND app = ? AND owner_id = ?`).get(id, s.app, s.owner)) ?? null) as Row | null;
}

export async function listCatalog(s: CatalogScope): Promise<CatalogProduct[]> {
  const rows = (await getDb()
    .prepare(`SELECT ${COLS} FROM wa_catalog_products WHERE app = ? AND owner_id = ? ORDER BY name COLLATE NOCASE, created_at LIMIT ${CATALOG_MAX}`)
    .all(s.app, s.owner)) as unknown as Row[];
  return rows.map(dto);
}

export async function createProduct(s: CatalogScope, input: CatalogInput): Promise<CatalogProduct> {
  const clean = cleanCatalogInput(input);
  const db = getDb();
  const n = (await db.prepare('SELECT COUNT(*) AS n FROM wa_catalog_products WHERE app = ? AND owner_id = ?').get(s.app, s.owner)) as { n: number };
  if (Number(n.n) >= CATALOG_MAX) throw new CatalogError('too_many', 400);
  const id = randomUUID();
  const at = nowIso();
  await db
    .prepare('INSERT INTO wa_catalog_products (id, app, owner_id, workspace_id, name, price, description, link, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, s.app, s.owner, s.ws, clean.name, clean.price, clean.description, clean.link, at, at);
  return { id, ...clean };
}

export async function updateProduct(s: CatalogScope, id: string, input: CatalogInput): Promise<CatalogProduct> {
  const before = await row(s, id);
  if (!before) throw new CatalogError('not_found', 404);
  const clean = cleanCatalogInput(input);
  const r = await getDb()
    .prepare('UPDATE wa_catalog_products SET name = ?, price = ?, description = ?, link = ?, updated_at = ? WHERE id = ? AND app = ? AND owner_id = ?')
    .run(clean.name, clean.price, clean.description, clean.link, nowIso(), id, s.app, s.owner);
  if (r.changes === 0) throw new CatalogError('not_found', 404);
  return dto({ ...before, ...clean });
}

/** Dueño del archivo de la foto (para borrarla y servirla). */
export function catalogFileOwner(s: CatalogScope): { userId: string } | { workspaceId: string } {
  return s.app === 'inbox' ? { userId: s.owner } : { workspaceId: s.ws };
}

async function dropFile(s: CatalogScope, url: string): Promise<void> {
  await deleteOwnedUploads(catalogFileOwner(s), [url], { app: s.app }).catch(() => undefined);
}

export async function deleteProduct(s: CatalogScope, id: string): Promise<boolean> {
  const before = await row(s, id);
  const gone = (await getDb().prepare('DELETE FROM wa_catalog_products WHERE id = ? AND app = ? AND owner_id = ?').run(id, s.app, s.owner)).changes > 0;
  if (gone && before?.media_url) await dropFile(s, before.media_url);
  return gone;
}

/** Pone (o cambia) la foto de un producto; la anterior se borra. Con `file` null la saca. Solo imágenes. */
export async function setProductPhoto(s: CatalogScope, id: string, file: File | null): Promise<CatalogProduct> {
  const before = await row(s, id);
  if (!before) throw new CatalogError('not_found', 404);
  if (file && !(file.type || '').startsWith('image/')) throw new CatalogError('not_image', 400);
  const stored = file
    ? await storeSavedMedia(
        file,
        s.app === 'inbox' ? { app: 'inbox', access: 'user', userId: s.owner, workspaceId: s.ws || s.owner } : { app: 'groups', access: 'workspace', workspaceId: s.ws },
      )
    : null;
  if (stored && !stored.type.startsWith('image/')) {
    await dropFile(s, stored.url);
    throw new CatalogError('not_image', 400);
  }
  const r = await getDb()
    .prepare(
      'UPDATE wa_catalog_products SET media_url = ?, media_name = ?, media_type = ?, media_size = ?, updated_at = ? WHERE id = ? AND app = ? AND owner_id = ? AND media_url = ?',
    )
    .run(stored?.url ?? '', stored?.name ?? '', stored?.type ?? '', stored?.size ?? 0, nowIso(), id, s.app, s.owner, before.media_url);
  if (r.changes === 0) {
    // Otro cambio entró antes: lo nuevo no queda colgado.
    if (stored) await dropFile(s, stored.url);
    throw new CatalogError('conflict', 409);
  }
  if (before.media_url) await dropFile(s, before.media_url);
  return dto({ ...before, media_url: stored?.url ?? '', media_name: stored?.name ?? '', media_type: stored?.type ?? '', media_size: stored?.size ?? 0 });
}

/** La URL guardada de la foto de un producto del catálogo, o null (la ruta la sirve con el permiso de quien pide). */
export async function productPhotoUrl(s: CatalogScope, id: string): Promise<string | null> {
  return (await row(s, id))?.media_url || null;
}
