import { getDb } from '@/lib/db';
import { iJson, withOwnerWs } from '@/lib/inbox/http';
import { getCurrentUser, type SessionUser } from '@/lib/session';
import { limitWrites } from '@/lib/write-limit';
import { inboxThreadHref } from '@/lib/wa-track';
import { visibleCrmRefs, waTrackHandler } from '@/lib/wa-track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/**
 * Issues de Track de un chat de WhatsApp de Inbox (lib/wa-track.ts), como en Lines: GET los vinculados con su estado;
 * POST { projectId, title } crea uno con los últimos mensajes como contexto o { identifier } vincula uno existente;
 * DELETE ?requestId= saca el vínculo (el issue sigue en Track). Solo la dueña de la bandeja, en un chat de WhatsApp,
 * y no uno bloqueado con PIN sin abrir.
 */
async function handle(req: Request, ctx: Ctx, write: boolean) {
  const { id } = await ctx.params;
  return withOwnerWs(async (owner, { ws }) => {
    const user = await getCurrentUser();
    if (!user) return iJson({ error: 'unauthorized' }, 401);
    const thread = (await getDb()
      .prepare('SELECT id, channel, title FROM inbox_threads WHERE id = ? AND owner_id = ? AND removed_at IS NULL')
      .get(id, owner)) as { id: string; channel: string; title: string } | undefined;
    if (!thread || thread.channel !== 'whatsapp') return iJson({ error: 'not_found' }, 404);
    const { chatLockBlocks } = await import('@/lib/chat-lock-http');
    if (await chatLockBlocks('inbox', owner, id)) return iJson({ error: 'locked' }, 423);
    if (write) {
      const limited = await limitWrites('inbox', owner);
      if (limited) return limited;
    }
    return waTrackHandler(req, { user, personId: owner, href: inboxThreadHref(id), loadChat: () => loadChat(user, owner, ws, thread) });
  });
}

async function loadChat(user: SessionUser, owner: string, ws: string, thread: { id: string; title: string }) {
  const db = getDb();
  const [messages, link] = await Promise.all([
    db
      .prepare(
        `SELECT from_me, body FROM inbox_messages
         WHERE thread_id = ? AND owner_id = ? AND revoked_at IS NULL AND body != ''
         ORDER BY sent_at DESC LIMIT 6`,
      )
      .all(thread.id, owner) as Promise<Array<{ from_me: number; body: string }>>,
    db.prepare('SELECT crm_contact_id, crm_company_id FROM inbox_crm_links WHERE thread_id = ? AND workspace_id = ? AND owner_id = ?').get(thread.id, ws, owner) as Promise<
      { crm_contact_id: string | null; crm_company_id: string | null } | undefined
    >,
  ]);
  const crm = await visibleCrmRefs(user, ws, { contactId: link?.crm_contact_id ?? null, companyId: link?.crm_company_id ?? null });
  return {
    href: inboxThreadHref(thread.id),
    ws,
    name: thread.title || 'WhatsApp',
    ...crm,
    messages: messages.reverse().map((m) => ({ fromMe: !!m.from_me, body: m.body })),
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
