/**
 * El archivo de una respuesta guardada (respuesta rápida de Lines, snippet de Inbox), del lado del navegador: se baja
 * por la ruta de la respuesta y vuelve como un File, que el composer suma a sus adjuntos como cualquier otro (la
 * bandeja lo sube y lo manda igual que uno elegido a mano).
 */

/** Hasta este tamaño se puede guardar (lib/saved-reply-media.ts, SAVED_MEDIA_MAX). */
export const SAVED_MEDIA_MAX = 4 * 1024 * 1024;

export async function fetchSavedMedia(url: string, media: { name: string; type: string }): Promise<File> {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error('media_unavailable');
  const blob = await res.blob();
  return new File([blob], media.name || 'file', { type: media.type || blob.type || 'application/octet-stream' });
}
