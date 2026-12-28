/**
 * Inbox: lo que una acción que deja el chat en la lista (fijar, favorito, VIP, leído) cambia en la fila, para
 * mostrarlo al instante mientras el servidor responde (como Lines: lib/groups-optimistic-patch.ts). La relectura
 * de la lista que sigue a cada acción lo confirma o lo corrige. Las que sacan el chat de la vista ya se adelantan
 * en InboxApp (runAction, LEAVES).
 */
import type { ThreadAction } from './core';
import type { ThreadDto } from './types';

export function optimisticThread(t: ThreadDto, action: ThreadAction): ThreadDto | null {
  switch (action.action) {
    case 'pin':
    case 'unpin':
      return { ...t, pinned: action.action === 'pin' };
    case 'favorite':
    case 'unfavorite':
      return { ...t, favorite: action.action === 'favorite' };
    case 'vip':
    case 'unvip':
      return { ...t, vip: action.action === 'vip' };
    case 'read':
      return { ...t, unread: 0 };
    case 'unread':
      // Igual que el servidor (lib/inbox/core.ts): si no tenía no leídos queda en 1; si tenía, no cambia.
      return { ...t, unread: t.unread || 1 };
    default:
      return null;
  }
}
