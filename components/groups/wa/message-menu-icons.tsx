import type { ReactNode } from 'react';
import { CheckCircle, CheckIcon, ChatIcon, CopyIcon, Download, FlagIcon, Forwarded, InfoIcon, PencilIcon, PinIcon, ReplyIcon, Retry, SmileyPlus, StarIcon, Ticket, Trash } from './icons';

/**
 * Un ícono por opción del menú de un mensaje (la flecha, el clic derecho o el toque largo), como WhatsApp: el mismo en
 * Lines (components/groups/ChatThread.tsx) e Inbox (components/inbox/wa/WaConversation.tsx). Va junto con
 * orderMessageMenu, así las dos apps no se separan. Una clave sin ícono queda como estaba (solo texto).
 */
const GLYPHS: Record<string, () => ReactNode> = {
  retry: () => <Retry size={18} />,
  remove: () => <Trash size={18} />,
  info: () => <InfoIcon size={18} />,
  reply: () => <ReplyIcon size={18} />,
  react: () => <SmileyPlus size={18} />,
  download: () => <Download size={18} />,
  star: () => <StarIcon size={18} />,
  pin: () => <PinIcon size={18} />,
  forward: () => <Forwarded size={18} />,
  copy: () => <CopyIcon size={18} />,
  copyImage: () => <CopyIcon size={18} />,
  edit: () => <PencilIcon size={18} />,
  stickerFav: () => <StarIcon size={18} />,
  replyPrivately: () => <ReplyIcon size={18} />,
  messageSender: () => <ChatIcon size={18} />,
  report: () => <FlagIcon size={18} />,
  hide: () => <Trash size={18} />,
  delete: () => <Trash size={18} />,
  deleteAll: () => <Trash size={18} />,
  select: () => <CheckCircle size={18} />,
  ticket: () => <Ticket size={18} />,
  task: () => <CheckIcon size={18} />,
};

/** Las claves que llevan ícono (para los tests). */
export const MESSAGE_MENU_GLYPH_KEYS: readonly string[] = Object.keys(GLYPHS);

export function withMessageMenuIcons<T extends { key: string; glyph?: ReactNode }>(items: readonly T[]): T[] {
  return items.map((it) => (it.glyph || !GLYPHS[it.key] ? it : { ...it, glyph: GLYPHS[it.key]() }));
}
