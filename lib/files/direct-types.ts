/**
 * Tipos que acepta la subida directa al storage (lib/files/direct-upload.ts) y
 * el tipo con que sube el navegador (lib/files/direct-upload-client.ts). Sin
 * imports de servidor: lo usan los dos lados.
 */

/** Nada que el navegador ejecute (HTML, SVG, JS, XML). */
export const MEDIA_TYPES = [
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp', 'image/heic', 'image/heif', 'image/tiff',
  'video/*', 'audio/*', 'application/pdf', 'application/zip', 'application/x-zip-compressed', 'application/gzip',
  'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text', 'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation', 'application/rtf', 'application/epub+zip',
  'application/json', 'application/octet-stream', 'application/x-7z-compressed', 'application/vnd.rar', 'application/x-tar',
  'text/plain', 'text/csv', 'text/markdown', 'text/calendar', 'text/vcard',
];

/** Adjuntos de WhatsApp (Lines e Inbox): cualquier tipo, como WhatsApp; lo que no es de la lista sube como octet-stream. */
export const ANY_TYPE_PURPOSES: readonly string[] = ['lines-media', 'inbox-media', 'inbox-schedule'];

/** ¿`type` (sin parámetros) entra en MEDIA_TYPES (con comodines como "video/*")? */
export function isMediaType(type: string): boolean {
  const t = (type || '').split(';')[0].trim().toLowerCase();
  if (!t) return false;
  return MEDIA_TYPES.some((m) => (m.endsWith('/*') ? t.startsWith(m.slice(0, -1)) && !/(html|svg|xml|javascript)/.test(t) : m === t));
}

/**
 * El tipo con que sube el navegador. Para un adjunto de WhatsApp, lo que no está en la lista (un ".gs" sin tipo, un
 * ".js" como text/javascript, un ".svg") sube como application/octet-stream: así el storage lo acepta y nunca queda
 * con un tipo que el navegador ejecutaría. Para lo demás, el tipo del archivo (el storage rechaza lo que no está).
 */
export function directContentType(purpose: string, type: string | undefined): string | undefined {
  if (!ANY_TYPE_PURPOSES.includes(purpose)) return type || undefined;
  return type && isMediaType(type) ? type : 'application/octet-stream';
}
