import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getChatRow } from '@/lib/groups';
import { chatGuard, groupsError, groupsSession, type GroupsSession } from '@/lib/groups-http';
import { linesChatHref } from '@/lib/wa-track';
import { visibleCrmRefs, waTrackHandler } from '@/lib/wa-track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Issues de Track de un chat de Lines (lib/wa-track.ts): GET los vinculados con su estado; POST { projectId, title }
 * crea uno con los últimos mensajes como contexto o { identifier } vincula uno existente; DELETE ?requestId= saca el
 * vínculo (el issue sigue en Track). Solo quien ve el chat, y no un chat bloqueado con PIN sin abrir.
 */
async function handle(req: Request, ctx: Ctx, write: boolean): Promise<NextResponse> {
  const s = await groupsSession(write ? { write: true } : {});
  if (s instanceof NextResponse) return s;
  const id = (await ctx.params).id;
  const guard = await chatGuard(s, id);
  if (guard instanceof NextResponse) return guard;
  const { chatLockBlocks } = await import('@/lib/chat-lock-http');
  if (await chatLockBlocks('lines', s.me, id)) return groupsError(423, 'locked');
  return waTrackHandler(req, { user: s.user, personId: s.me, href: linesChatHref(id), loadChat: () => loadChat(s, id) });
}

async function loadChat(s: GroupsSession, id: string) {
  const row = await getChatRow(s.ws, id);
  if (!row) throw new Error('chat_not_found');
  const messages = (await getDb()
    .prepare(
      `SELECT direction, body FROM groups_messages
       WHERE chat_id = ? AND user_id = ? AND direction IN ('in', 'out') AND deleted_at IS NULL AND body != ''
       ORDER BY created_at DESC LIMIT 6`,
    )
    .all(id, s.ws)) as Array<{ direction: string; body: string }>;
  const crm = await visibleCrmRefs(s.user, s.ws, { contactId: row.crm_contact_id ?? null, companyId: row.crm_company_id ?? null });
  return {
    href: linesChatHref(id),
    ws: s.ws,
    name: row.name || 'WhatsApp',
    ...crm,
    messages: messages.reverse().map((m) => ({ fromMe: m.direction === 'out', body: m.body })),
  };
}

export async function GET(req: Request, ctx: Ctx) {
  return handle(req, ctx, false);
}

export async function POST(req: Request, ctx: Ctx) {
  return handle(req, ctx, true);
}

export async function DELETE(req: Request, ctx: Ctx) {
  return handle(req, ctx, true);
}
