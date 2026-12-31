/**
 * "Llegar a cero" (Get Me To Zero de Superhuman): marcar Hecho de una vez los chats de la vista o la carpeta abierta
 * cuya última actividad es más vieja que un corte (un día, una semana, un mes, o todos). Los fijados quedan: se fijaron
 * para tenerlos a mano. Los chats se eligen con la misma consulta de la lista (lib/inbox/core.ts listThreadsPage), así
 * lo que se marca es lo que la persona ve en esa vista; hasta ZERO_MAX por vez (lib/inbox/zero-rules.ts), que es lo que deshace la acción masiva.
 */
import { listThreadsPage } from './core';
import { threadAction } from './send';
import { withInboxSameChatIds } from './same-chat';
import type { InternalSet } from '../internal-contacts';
import type { InboxView } from './types';
import { ZERO_MAX, zeroCutoff, zeroPicks, type ZeroAge } from './zero-rules';

/** Cuántos chats recorre como mucho para encontrarlos (la lista va de lo más nuevo a lo más viejo). */
const SCAN_MAX = 5000;
const PAGE = 250;

export interface ZeroScope {
  view: InboxView;
  folderId?: string;
  accountId?: string;
  internal?: InternalSet;
  now?: Date;
}

/** Los chats que entran (ids, hasta ZERO_MAX) y si quedaron más afuera del tope. */
export async function zeroCandidates(owner: string, age: ZeroAge, scope: ZeroScope): Promise<{ ids: string[]; more: boolean }> {
  const now = scope.now ?? new Date();
  const cutoff = zeroCutoff(age, now);
  const ids: string[] = [];
  let cursor: string | null = '';
  let seen = 0;
  while (cursor !== null && seen < SCAN_MAX) {
    const page = await listThreadsPage(owner, { view: scope.view, folderId: scope.folderId, accountId: scope.accountId, internal: scope.internal, now, limit: PAGE, cursor });
    for (const t of page.threads) {
      if (!zeroPicks(t, cutoff)) continue;
      if (ids.length >= ZERO_MAX) return { ids, more: true };
      ids.push(t.id);
    }
    seen += page.threads.length;
    cursor = page.next;
  }
  return { ids, more: cursor !== null };
}

/**
 * Marca Hecho los chats que entran (en Gmail y Outlook salen de la bandeja, como E) y devuelve los que cambiaron, para
 * deshacer. El mismo chat en otra cuenta (una fila en la bandeja) también, como con E.
 */
export async function getToZero(owner: string, age: ZeroAge, scope: ZeroScope): Promise<{ ids: string[]; more: boolean }> {
  const { ids, more } = await zeroCandidates(owner, age, scope);
  if (!ids.length) return { ids: [], more };
  const changed = await threadAction(owner, await withInboxSameChatIds(owner, ids), { action: 'done' }, 'bulk');
  const picked = new Set(ids);
  return { ids: changed.filter((x) => picked.has(x)), more };
}
