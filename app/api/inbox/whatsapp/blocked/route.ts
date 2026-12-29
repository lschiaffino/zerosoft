import { iJson, withOwner } from '@/lib/inbox/http';
import { waProviderFor, whatsappAccountFor } from '@/lib/inbox/whatsapp';
import { InboxError } from '@/lib/inbox/types';
import { inboxBlockCandidates, inboxDmOf, listInboxBlocked } from '@/lib/inbox/wa-blocked';
import { limitByIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function accountParam(req: Request): string | null {
  return new URL(req.url).searchParams.get('account') || null;
}

/**
 * Los contactos bloqueados de uno de tus números de WhatsApp, como Ajustes › Privacidad › Contactos bloqueados.
 * Con `?candidates=1&q=`: los chats 1:1 sin bloquear para "Agregar". Mismo formato que /api/groups/blocked.
 */
export async function GET(req: Request) {
  return withOwner(async (owner) => {
    const account = await whatsappAccountFor(owner, accountParam(req));
    if (!account) throw new InboxError('not_found', 404);
    const params = new URL(req.url).searchParams;
    if (params.get('candidates') === '1') return iJson({ candidates: await inboxBlockCandidates(owner, account.id, params.get('q') ?? '') });
    let canBlock = false;
    if (account.status === 'connected') {
      try {
        canBlock = !!waProviderFor(account).blockContact;
      } catch {
        canBlock = false;
      }
    }
    return iJson({ blocked: await listInboxBlocked(owner, account.id), canBlock });
  });
}

/** Bloquea o desbloquea en WhatsApp un chat 1:1 del número: `{ chatId, block }`. */
export async function POST(req: Request) {
  const limited = await limitByIp(req, 'inbox-wa-blocked', 60, 600).catch(() => null);
  if (limited) return limited;
  return withOwner(async (owner) => {
    const account = await whatsappAccountFor(owner, accountParam(req));
    if (!account) throw new InboxError('not_found', 404);
    const body = (await req.json().catch(() => null)) as { chatId?: unknown; block?: unknown } | null;
    const chatId = typeof body?.chatId === 'string' ? body.chatId.slice(0, 100) : '';
    if (!chatId || typeof body?.block !== 'boolean') throw new InboxError('invalid_input', 400);
    if (!(await inboxDmOf(owner, account.id, chatId))) throw new InboxError('not_found', 404);
    const { setBlocked } = await import('@/lib/inbox/wa-meta');
    await setBlocked(owner, chatId, body.block);
    return iJson({ ok: true });
  });
}
