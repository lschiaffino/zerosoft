/**
 * Un mensaje destacado en la lista de todos los chats ("Mensajes destacados" de WhatsApp Web), con la misma forma en
 * Lines (lib/groups-starred.ts) e Inbox (lib/inbox/starred.ts) para la misma pantalla
 * (components/groups/wa/StarredAll.tsx).
 */
export interface StarredItem {
  id: string;
  chatId: string;
  chatName: string;
  group: boolean;
  fromMe: boolean;
  senderName: string;
  body: string;
  /** Lines: el tipo MIME; Inbox: image, video, audio, document, sticker. */
  mediaType: string;
  mediaName: string;
  sentAt: string;
}

/** La clase de adjunto para mostrar ("Foto", "Video"...), igual con un tipo MIME (Lines) o con uno corto (Inbox). */
export function starredMediaKind(mediaType: string): '' | 'image' | 'video' | 'audio' | 'document' | 'sticker' {
  const t = (mediaType || '').toLowerCase();
  if (!t) return '';
  if (t === 'sticker' || t === 'image/webp') return 'sticker';
  if (t === 'image' || t.startsWith('image/')) return 'image';
  if (t === 'video' || t.startsWith('video/')) return 'video';
  if (t === 'audio' || t === 'ptt' || t.startsWith('audio/')) return 'audio';
  return 'document';
}

/** Filtro de la lista: el texto, el chat o quien lo mandó contienen lo buscado (sin mayúsculas ni acentos). */
export function starredMatches(item: Pick<StarredItem, 'body' | 'chatName' | 'senderName' | 'mediaName'>, q: string): boolean {
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
  const needle = norm(q.trim());
  if (!needle) return true;
  return [item.body, item.chatName, item.senderName, item.mediaName].some((s) => norm(s || '').includes(needle));
}
