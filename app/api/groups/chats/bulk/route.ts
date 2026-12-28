import { NextResponse } from 'next/server';
import { BULK_ACTIONS, bulkChats, type BulkAction } from '@/lib/groups-inbox';
import { groupsError, groupsSession, handleGroupsError, readJson, sessionViewer, str, strArr } from '@/lib/groups-http';
import { canSeeChat } from '@/lib/groups-access';
import { moveChatsToFolder } from '@/lib/groups-lines';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Acciones en masa sobre chats de la bandeja: { ids, action } con action
 * close, reopen, read, unread, pin, unpin, archive, unarchive, assign (con assignedTo, null para
 * quitar), label_add o label_remove (con labelId, sin tocar las otras etiquetas). Hasta 200 chats; cada uno queda en su historial.
 */
export async function POST(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const b = await readJson(req);
  const action = str(b.action, 20) as BulkAction | 'folder' | undefined;
  if (action === 'folder') {
    // Mover a una carpeta propia o del equipo (folderId null la saca: `scope` dice de cuál, 'personal' por defecto,
    // 'team' o 'all'). Solo chats que esta persona ve, que son los que puede editar. La de otra persona es 404.
    const ids = strArr(b.ids, 200);
    if (ids.length === 0) return groupsError(400, 'no_recipients');
    const scope = b.scope === 'team' || b.scope === 'all' ? b.scope : 'personal';
    try {
      return NextResponse.json(await moveChatsToFolder(s.ws, await sessionViewer(s), ids, typeof b.folderId === 'string' && b.folderId ? b.folderId : null, { kind: scope }));
    } catch (err) {
      return handleGroupsError(err);
    }
  }
  if (!action || !(BULK_ACTIONS as readonly string[]).includes(action)) return groupsError(400, 'invalid_action');
  // Solo los chats que esta persona puede ver (acceso por etiqueta); el resto cuenta como fallido.
  const all = strArr(b.ids, 200);
  const viewer = await sessionViewer(s);
  const ids: string[] = [];
  for (const id of all) if (await canSeeChat(viewer, id)) ids.push(id);
  if (all.length === 0) return groupsError(400, 'no_recipients');
  try {
    // Cerrar, reabrir, leer y archivar valen para el mismo chat en las otras líneas (la bandeja lo muestra una vez).
    const { withSameChatIds } = await import('@/lib/groups-same-chat');
    const shared = action === 'close' || action === 'reopen' || action === 'read' || action === 'archive' || action === 'unarchive';
    const targets = shared ? await withSameChatIds(s.ws, viewer, ids) : ids;
    const res = await bulkChats(s.ws, s.me, targets, action as BulkAction, action === 'label_add' || action === 'label_remove' ? str(b.labelId, 100) : b.assignedTo === null ? null : str(b.assignedTo, 100));
    return NextResponse.json({ updated: Math.min(res.updated, ids.length), failed: res.failed + (all.length - ids.length) });
  } catch (err) {
    return handleGroupsError(err);
  }
}
