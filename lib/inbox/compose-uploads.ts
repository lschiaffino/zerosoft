/**
 * Inbox: archivos subidos para mandar (adjuntos de un correo, el archivo de un programado, una foto de grupo) que
 * nunca salieron. Viven en la carpeta 'inbox' del storage y se borran al mandarlos; si la persona los saca de la
 * lista, cierra el correo sin mandarlo o cambia de chat, la pantalla pide borrarlos (discardComposeUploads), y lo que
 * igual quede (una pestaña cerrada de golpe) lo barre el cron cada hora (sweepComposeUploads). Lo que guarda Inbox
 * para mostrar (fotos y archivos recibidos) está en otra carpeta ('inbox-media') y no se toca. Server-only.
 */
import { getDb } from '../db';
import type { StoredFileRow } from '../files/store';
import { isFileUrlPath } from '../files/url';

/**
 * Un archivo subido para mandar y que nada usa vive a lo sumo esto: tres días, así un correo a medio escribir en una
 * pestaña que quedó abierta el fin de semana todavía sale con sus adjuntos.
 */
export const COMPOSE_UPLOAD_TTL_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Programados que todavía pueden salir (o reintentarse a mano): su archivo se queda, también una imagen puesta dentro
 * del texto de un correo programado (![nombre](/api/files/…), lib/inbox/email-format.ts).
 */
const KEEP_SCHEDULED = "('pending', 'sending', 'failed', 'missed')";

/**
 * Borra archivos que la persona subió para mandar y ya no va a mandar. Solo los suyos, de la carpeta de Inbox y que
 * ningún programado suyo todavía use. Devuelve cuántos borró.
 */
export async function discardComposeUploads(owner: string, urls: unknown): Promise<number> {
  const list = Array.isArray(urls) ? [...new Set(urls.filter((u): u is string => typeof u === 'string' && isFileUrlPath(u)))].slice(0, 20) : [];
  if (!list.length) return 0;
  const { ownedFileRow, deleteFileUrls } = await import('../files/store');
  const gone: string[] = [];
  for (const url of list) {
    const row = await ownedFileRow(url, { userId: owner });
    if (!row || row.folder !== 'inbox') continue;
    const used = await getDb()
      .prepare(`SELECT 1 FROM inbox_scheduled WHERE owner_id = ? AND (media_url = ? OR instr(body, ?) > 0) AND status IN ${KEEP_SCHEDULED} LIMIT 1`)
      .get(owner, url, `(${url})`);
    if (!used) gone.push(url);
  }
  if (gone.length) await deleteFileUrls(gone);
  return gone.length;
}

const UNUSED = `f.folder = 'inbox' AND f.created_at < ? AND f.legacy_key IS NULL
  AND NOT EXISTS (SELECT 1 FROM inbox_scheduled s WHERE (s.media_url LIKE '/api/files/' || f.id || '/%' OR instr(s.body, '](/api/files/' || f.id || '/') > 0) AND s.status IN ${KEEP_SCHEDULED})`;

/**
 * Cron: los archivos de la carpeta de Inbox de más de tres días que ningún programado usa. Cada uno se reclama
 * borrando su fila con la misma condición (compare-and-set): dos corridas a la vez no lo borran dos veces, y uno que
 * un programado empezó a usar entre la lectura y el borrado se queda. Solo después se borran los bytes.
 */
export async function sweepComposeUploads(now = new Date(), limit = 200): Promise<number> {
  const before = new Date(now.getTime() - COMPOSE_UPLOAD_TTL_MS).toISOString();
  const db = getDb();
  const rows = (await db
    .prepare(`SELECT f.* FROM stored_files f WHERE ${UNUSED} ORDER BY f.created_at LIMIT ?`)
    .all(before, Math.min(Math.max(limit, 1), 1000))) as unknown as StoredFileRow[];
  if (!rows.length) return 0;
  const { discardBytes } = await import('../files/store');
  let n = 0;
  for (const row of rows) {
    const claim = await db.prepare(`DELETE FROM stored_files WHERE id = ? AND id IN (SELECT f.id FROM stored_files f WHERE ${UNUSED})`).run(row.id, before);
    if (!claim.changes) continue;
    await discardBytes(row.ref).catch(() => undefined);
    n++;
  }
  return n;
}
