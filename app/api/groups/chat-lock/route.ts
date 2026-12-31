import { NextResponse } from 'next/server';
import { groupsSession, sessionViewer, type GroupsSession } from '@/lib/groups-http';
import { canSeeChat } from '@/lib/groups-access';
import { chatLockGet, chatLockPost, type ChatLockCtx } from '@/lib/chat-lock-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function ctxFor(s: GroupsSession): ChatLockCtx {
  return {
    app: 'lines',
    personId: s.me,
    ws: s.ws,
    // Solo los chats que la persona ve, y el mismo chat en sus otras líneas (la bandeja lo muestra una vez).
    visibleIds: async (ids) => {
      const viewer = await sessionViewer(s);
      const seen: string[] = [];
      for (const id of ids) if (await canSeeChat(viewer, id)) seen.push(id);
      const { withSameChatIds } = await import('@/lib/groups-same-chat');
      return withSameChatIds(s.ws, viewer, seen);
    },
  };
}

/** Chats bloqueados de quien pide en Lines: si tiene PIN, cuántos y si la carpeta está abierta (lib/chat-lock-http.ts). */
export async function GET() {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  return chatLockGet(ctxFor(s));
}

/** PIN, abrir o cerrar "Chats bloqueados", bloquear o desbloquear chats ({ action }, lib/chat-lock-http.ts). */
export async function POST(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  return chatLockPost(req, ctxFor(s));
}
