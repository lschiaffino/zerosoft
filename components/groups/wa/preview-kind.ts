/**
 * El tipo del último mensaje de un chat, para el ícono de la fila de la lista, como WhatsApp Web: la cámara para
 * una foto, el documento, el sticker, el pin de la ubicación, la persona de un contacto, el gráfico de una encuesta.
 * Un mensaje de video (el video redondo, ptvMessage) es `videoNote`: la cámara y "Mensaje de video", como WhatsApp.
 * Lo usan Lines (components/groups/InboxShell.tsx) e Inbox (components/inbox/wa/ChatRow.tsx), así las dos listas
 * muestran lo mismo.
 */

export type PreviewKind = '' | 'image' | 'video' | 'videoNote' | 'gif' | 'voice' | 'audio' | 'document' | 'sticker' | 'location' | 'contact' | 'poll' | 'event';

const KINDS = new Set<PreviewKind>(['image', 'video', 'videoNote', 'gif', 'voice', 'audio', 'document', 'sticker', 'location', 'contact', 'poll', 'event']);

/** Marcadores de la vista previa guardada ("[image]", "[file]"...) que dicen el tipo cuando no hay `kind`. */
const TOKEN_KIND: Record<string, PreviewKind> = {
  image: 'image',
  video: 'video',
  gif: 'gif',
  audio: 'audio',
  voice: 'voice',
  file: 'document',
  document: 'document',
  sticker: 'sticker',
  location: 'location',
  contact: 'contact',
};

/**
 * `kind`: el tipo que mandó el servidor (Lines: `lastKind`, de la media o del mensaje; Inbox: `lastKind`).
 * `preview`: la vista previa guardada. '' si es texto (o un aviso, una llamada, un mensaje borrado).
 */
export function previewKind(kind: string | null | undefined, preview: string | null | undefined): PreviewKind {
  const k = String(kind ?? '').toLowerCase() as PreviewKind;
  const p = String(preview ?? '').trim();
  // Un GIF de WhatsApp es un video que se reproduce solo: la media dice "video" y la vista previa "[gif]".
  if (k === 'video' && p === '[gif]') return 'gif';
  if ((k as string) === 'videonote') return 'videoNote';
  if (KINDS.has(k)) return k;
  const m = /^\[([a-z]+)\]$/.exec(p);
  return (m && TOKEN_KIND[m[1]]) || '';
}

/** La pregunta de una encuesta sin el "📊 " que le pone la vista previa guardada (el ícono ya lo dice). */
export function withoutPollMark(preview: string): string {
  return preview.replace(/^📊\s*/u, '');
}
