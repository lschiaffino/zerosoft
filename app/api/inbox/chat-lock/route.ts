import { NextResponse } from 'next/server';
import { withOwner } from '@/lib/inbox/http';
import { getDb } from '@/lib/db';
import { chatLockGet, chatLockPost, type ChatLockCtx } from '@/lib/chat-lock-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function ctxFor(owner: string): ChatLockCtx {
  return {
    app: 'inbox',
    personId: owner,
    ws: owner,
    // Solo chats de WhatsApp del buzón de la persona, con el mismo chat en sus otras cuentas.
    visibleIds: async (ids) => {
      const rows = (await getDb()
        .prepare(`SELECT id FROM inbox_threads WHERE owner_id = ? AND channel = 'whatsapp' AND id IN (${ids.map(() => '?').join(',')})`)
        .all(owner, ...ids)) as Array<{ id: string }>;
      const { withInboxSameChatIds } = await import('@/lib/inbox/same-chat');
      return withInboxSameChatIds(owner, rows.map((r) => r.id));
    },
  };
}

/** Chats bloqueados de quien pide en Inbox: si tiene PIN, cuántos y si la carpeta está abierta (lib/chat-lock-http.ts). */
export async function GET() {
  return withOwner(async (owner) => chatLockGet(ctxFor(owner)));
}

/** PIN, abrir o cerrar "Chats bloqueados", bloquear o desbloquear chats ({ action }, lib/chat-lock-http.ts). */
export async function POST(req: Request): Promise<NextResponse> {
  return withOwner(async (owner) => chatLockPost(req, ctxFor(owner)));
}
