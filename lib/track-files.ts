import { put } from '@vercel/blob';
import {
  AttachmentStorageError,
  cleanDisplayName,
  cleanMime,
  fileAttachments,
  isPrivateRef,
  LEGACY_MAX_BYTES,
  localMaxBytes,
  prefixFor,
  privateToken,
  safeSegment,
  storageMode,
  type StoredFile,
} from './file-attachments';
import { saveUpload } from './uploads';

/**
 * Adjuntos de issues de Track (lib/file-attachments.ts): store privado
 * TRACK_BLOB_READ_WRITE_TOKEN o FILES_BLOB_READ_WRITE_TOKEN; en self-host,
 * disco local cifrado (UPLOADS_DIR/track-files); en Vercel sin store privado,
 * el modo 'legacy' (saveUpload como antes).
 */
// Sin store privado en Vercel: los adjuntos siguen yendo al store de siempre (hasta 4 MB).
export const trackFiles = fileAttachments({ app: 'track', envPrefix: 'TRACK', legacyFolder: 'track' });

/** Ruta autorizada que sirve un adjunto privado (las refs "blobp:"/"local:" no son URLs). */
export function trackAttachmentHref(issueId: string, attachmentId: string): string {
  return `/api/track/issues/${issueId}/attachments/${attachmentId}`;
}

/** La fila como la ve el cliente: los adjuntos privados apuntan a la ruta autorizada. */
export function presentTrackAttachment<T extends { id: string; issue_id: string; url: string }>(row: T): T {
  return isPrivateRef(row.url) ? { ...row, url: trackAttachmentHref(row.issue_id, row.id) } : row;
}

/**
 * Guarda desde el servidor (sin sesión: un webhook) un archivo para el issue,
 * en el mismo lugar que una subida desde la app: Blob privado bajo
 * track/<issue>/, disco local cifrado o, en modo 'legacy', saveUpload con el
 * workspace dueño (`owner.workspaceId`, el que mira la ruta del adjunto).
 * Lanza si no entra o no hay dónde guardarlo.
 */
export async function storeTrackFile(
  issueId: string,
  file: { filename: string; contentType: string; data: Buffer },
  owner: { workspaceId: string; userId: string },
): Promise<StoredFile> {
  const filename = cleanDisplayName(file.filename);
  const contentType = cleanMime(file.contentType);
  const size = file.data.length;
  const mode = storageMode(trackFiles);
  if (size === 0) throw new Error('empty_file');
  if (mode === 'blob') {
    if (size > trackFiles.maxBytes) throw new Error('too_large');
    const blob = await put(`${prefixFor(trackFiles, issueId)}${safeSegment(filename)}`, file.data, {
      access: 'private',
      token: privateToken(trackFiles)!,
      contentType,
      addRandomSuffix: false,
    });
    return { ref: `blobp:${blob.pathname}`, filename, contentType, size };
  }
  if (mode === 'local') {
    if (size > localMaxBytes()) throw new Error('too_large');
    const saved = await trackFiles.store.writeSealed(
      (async function* () {
        yield file.data;
      })(),
      localMaxBytes(),
    );
    return { ref: saved.ref, filename, contentType, size: saved.size };
  }
  if (mode === 'legacy') {
    if (size > LEGACY_MAX_BYTES) throw new Error('too_large');
    const url = await saveUpload('track', filename, contentType, file.data, { app: 'track', access: 'internal', workspaceId: owner.workspaceId, userId: owner.userId });
    return { ref: url, filename, contentType, size };
  }
  throw new AttachmentStorageError('storage_not_configured');
}
