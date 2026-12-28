/** Guardar y leer el orden y las carpetas de Favoritos de Track por persona (lib/track-favorite-order.ts, lib/track-favorite-folders.ts). */
import { getDb } from './db';
import { FAVORITE_KEY_RE, FAVORITE_ORDER_MAX } from './track-favorite-order';
import { sanitizeFolders, type FavoriteFolder } from './track-favorite-folders';

export async function getFavoriteOrder(userId: string): Promise<string[]> {
  const row = (await getDb().prepare('SELECT keys FROM track_favorite_order WHERE user_id = ?').get(userId)) as { keys: string } | undefined;
  if (!row) return [];
  try {
    const parsed = JSON.parse(row.keys) as unknown;
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string' && FAVORITE_KEY_RE.test(k)) : [];
  } catch {
    return [];
  }
}

/** Guarda el orden (sin repetidos ni claves inválidas, hasta FAVORITE_ORDER_MAX). */
export async function setFavoriteOrder(userId: string, keys: string[]): Promise<string[]> {
  const clean = [...new Set(keys.filter((k) => FAVORITE_KEY_RE.test(k)))].slice(0, FAVORITE_ORDER_MAX);
  await getDb()
    .prepare(
      `INSERT INTO track_favorite_order (user_id, keys, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET keys = excluded.keys, updated_at = excluded.updated_at`,
    )
    .run(userId, JSON.stringify(clean), new Date().toISOString());
  return clean;
}

export async function getFavoriteFolders(userId: string): Promise<FavoriteFolder[]> {
  const row = (await getDb().prepare('SELECT folders FROM track_favorite_folders WHERE user_id = ?').get(userId)) as { folders: string } | undefined;
  if (!row) return [];
  try {
    return sanitizeFolders(JSON.parse(row.folders));
  } catch {
    return [];
  }
}

/** Guarda las carpetas (ya limpias con sanitizeFolders) y devuelve lo guardado. */
export async function setFavoriteFolders(userId: string, folders: unknown): Promise<FavoriteFolder[]> {
  const clean = sanitizeFolders(folders);
  await getDb()
    .prepare(
      `INSERT INTO track_favorite_folders (user_id, folders, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET folders = excluded.folders, updated_at = excluded.updated_at`,
    )
    .run(userId, JSON.stringify(clean), new Date().toISOString());
  return clean;
}
