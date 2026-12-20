/**
 * El archivo de una respuesta guardada: la respuesta rápida de Lines (lib/groups.ts) y el snippet de Inbox
 * (lib/inbox/core.ts), como las respuestas rápidas de WhatsApp Business, que llevan una foto, un video o un documento.
 * Se guarda una vez en el storage de archivos (lib/files/store.ts) y, al usar la respuesta, el composer lo baja por la
 * ruta de la respuesta y lo pone en la bandeja de adjuntos como cualquier archivo. Server-only.
 */
import type { FileAccess } from './files/store';
import { chatAttachmentMime, saveUpload, UploadError } from './uploads';

/** Hasta este tamaño: se guarda y se baja por una función (Vercel corta los cuerpos en 4,5 MB). */
export const SAVED_MEDIA_MAX = 4 * 1024 * 1024;

/** Lo que el cliente ve del archivo (la URL no sale: se baja por la ruta de la respuesta, que chequea el permiso). */
export interface SavedMedia {
  name: string;
  type: string;
  size: number;
}

export interface StoredSavedMedia extends SavedMedia {
  url: string;
}

export class SavedMediaError extends Error {
  constructor(
    public code: 'invalid_input' | 'file_too_large' | 'storage_unavailable' | 'upload_failed',
    public status: number,
  ) {
    super(code);
  }
}

/** El pedido no puede traer un archivo más grande que el tope (antes de leerlo entero). */
export function checkSavedMediaLength(req: Request): void {
  if (Number(req.headers.get('content-length') ?? 0) > SAVED_MEDIA_MAX + 64 * 1024) throw new SavedMediaError('file_too_large', 413);
}

/** El archivo de un campo del formulario: null si no vino (o vino vacío); error si pasa del tope. */
export function savedMediaFile(value: FormDataEntryValue | null): File | null {
  if (!(value instanceof Blob) || value.size === 0) return null;
  if (value.size > SAVED_MEDIA_MAX) throw new SavedMediaError('file_too_large', 413);
  return value as File;
}

/**
 * Guarda el archivo (cualquier tipo, como WhatsApp: lo que no es de la lista se informa como
 * application/octet-stream y sale como documento). `access`: quién lo lee por /api/files (igual se sirve por la ruta
 * de la respuesta).
 */
export async function storeSavedMedia(file: File, opts: { app: 'groups' | 'inbox'; access: FileAccess; userId?: string; workspaceId?: string }): Promise<StoredSavedMedia> {
  const name = (file.name || 'file').slice(0, 200);
  const declared = (file.type || 'application/octet-stream').slice(0, 100);
  const type = chatAttachmentMime(name, declared);
  try {
    const url = await saveUpload('chat', name, declared, Buffer.from(await file.arrayBuffer()), {
      app: opts.app,
      access: opts.access,
      anyType: true,
      ...(opts.userId ? { userId: opts.userId } : {}),
      ...(opts.workspaceId ? { workspaceId: opts.workspaceId } : {}),
    });
    return { url, name, type, size: file.size };
  } catch (err) {
    if (err instanceof UploadError) throw new SavedMediaError(err.code === 'storage_unavailable' ? 'storage_unavailable' : 'upload_failed', err.status);
    throw err;
  }
}

/** Lo que va en la fila: vacío cuando no hay archivo. */
export function mediaOf(row: { media_url?: string | null; media_name?: string | null; media_type?: string | null; media_size?: number | null }): SavedMedia | null {
  if (!row.media_url) return null;
  return { name: row.media_name || 'file', type: row.media_type || 'application/octet-stream', size: Number(row.media_size ?? 0) };
}
