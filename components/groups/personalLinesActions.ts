'use server';

import { getCurrentUser } from '@/lib/session';
import { numberManager } from '@/lib/groups-number-perms';
import { moveLineToWorkspace } from '@/lib/groups-line-move';

/**
 * "Pasar al workspace" desde el aviso de Ajustes › Números (lib/groups-line-move.ts). Server action y
 * no ruta de la API: es de la persona sobre su propio espacio, desde el navegador. La persona está
 * en el workspace (actingUser) y ahí puede agregar líneas.
 */
export async function movePersonalLine(numberId: string): Promise<{ ok: true; chats: number } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user?.actingUser) return { ok: false, error: 'forbidden' };
  if (!numberManager(user).canAdd) return { ok: false, error: 'forbidden' };
  if (typeof numberId !== 'string' || !numberId || numberId.length > 100) return { ok: false, error: 'not_found' };
  const res = await moveLineToWorkspace({ personId: user.actingUser.id, numberId, workspaceOwnerId: user.id });
  if (typeof res === 'string') return { ok: false, error: res === 'not_member' || res === 'not_hidden' ? 'forbidden' : res };
  return { ok: true, chats: res.chats };
}
